import { z } from 'astro/zod';
import { isHandled, type HandledEvent } from './events';
import type { LedgerEntry } from './row';

export interface StripeEventLike {
  readonly id: string;
  readonly type: string;
  readonly created: number;
  readonly data: {
    readonly object: unknown;
    /** On an `.updated` event, the old values of the fields that changed. */
    readonly previous_attributes?: unknown;
  };
}

export type Classified =
  | { readonly action: 'record'; readonly row: LedgerEntry }
  | { readonly action: 'ignore'; readonly reason: string };

export class UnreadableEvent extends Error {
  constructor(
    readonly eventId: string,
    readonly eventType: string,
  ) {
    super(`unreadable ${eventType} event ${eventId}`);
    this.name = 'UnreadableEvent';
  }
}

const idOf = z
  .union([z.string().min(1), z.object({ id: z.string().min(1) })])
  .transform((value) => (typeof value === 'string' ? value : value.id));

const optionalId = idOf.nullish().transform((value) => value ?? null);

const text = z
  .string()
  .nullish()
  .transform((value) => value ?? null);

const session = z.object({
  id: z.string().min(1),
  payment_status: z.enum(['paid', 'unpaid', 'no_payment_required']),
  payment_intent: optionalId,
  customer: optionalId,
  payment_link: optionalId,
  mode: text,
  metadata: z
    .record(z.string(), z.string())
    .nullish()
    .transform((value) => value ?? {}),
  amount_total: z.number().int().nullish(),
  currency: z.string().min(1).nullish(),
  customer_details: z
    .object({ name: text, email: text })
    .nullish()
    .transform((value) => value ?? { name: null, email: null }),
  custom_fields: z
    .array(
      z.object({
        key: z.string(),
        text: z
          .object({ value: text })
          .nullish()
          .transform((value) => value?.value ?? null),
      }),
    )
    .nullish()
    .transform((value) => value ?? []),
});

const refund = z.object({
  id: z.string().min(1),
  amount: z.number().int(),
  currency: z.string().min(1),
  status: z.string().min(1),
  payment_intent: optionalId,
  charge: optionalId,
});

const charge = z.object({
  id: z.string().min(1),
  amount_refunded: z.number().int(),
  currency: z.string().min(1),
  payment_intent: optionalId,
  customer: optionalId,
});

const dispute = z.object({
  id: z.string().min(1),
  amount: z.number().int(),
  currency: z.string().min(1),
  status: z.string().min(1),
  payment_intent: optionalId,
  charge: optionalId,
});

const customer = z.object({ id: z.string().min(1), email: text });

const emailEdit = z.object({ email: text });

const INSTAGRAM_FIELD = 'instagram';
const WORKSHOP_LABEL = 'workshop';

function parse<T extends z.ZodType>(
  schema: T,
  event: StripeEventLike,
  value: unknown = event.data.object,
): z.output<T> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new UnreadableEvent(event.id, event.type);
  return parsed.data;
}

function recordSession(
  event: StripeEventLike,
  eventType: HandledEvent,
  storedAt: number,
): Classified {
  const object = parse(session, event);
  if (object.mode === 'payment' && object.amount_total == null) {
    throw new UnreadableEvent(event.id, event.type);
  }
  const common = {
    eventId: event.id,
    objectId: object.id,
    objectKey: object.id,
    eventType,
    paymentIntent: object.payment_intent,
    chargeId: null,
    customerId: object.customer,
    amount: object.amount_total ?? 0,
    currency: object.currency ?? '',
    eventCreated: event.created,
    storedAt,
    sessionId: object.id,
    paymentLinkId: object.payment_link,
    mode: object.mode,
    workshop: object.metadata[WORKSHOP_LABEL] ?? null,
    buyerName: object.customer_details.name,
    buyerEmail: object.customer_details.email,
    instagram:
      object.custom_fields.find((field) => field.key === INSTAGRAM_FIELD)
        ?.text ?? null,
  };
  if (eventType === 'checkout.session.async_payment_failed') {
    return {
      action: 'record',
      row: { ...common, kind: 'payment_failed', status: 'failed' },
    };
  }
  if (object.payment_status === 'unpaid') {
    return { action: 'ignore', reason: 'unpaid, waiting for async payment' };
  }
  return {
    action: 'record',
    row: { ...common, kind: 'payment', status: object.payment_status },
  };
}

function recordRefund(
  event: StripeEventLike,
  eventType: HandledEvent,
  storedAt: number,
): Classified {
  const object = parse(refund, event);
  return {
    action: 'record',
    row: {
      kind: 'refund',
      eventId: event.id,
      objectId: object.id,
      objectKey: `${object.id}:${object.status}`,
      eventType,
      paymentIntent: object.payment_intent,
      chargeId: object.charge,
      customerId: null,
      amount: object.amount,
      currency: object.currency,
      status: object.status,
      eventCreated: event.created,
      storedAt,
    },
  };
}

function recordChargeRefunded(
  event: StripeEventLike,
  storedAt: number,
): Classified {
  const object = parse(charge, event);
  return {
    action: 'record',
    row: {
      kind: 'charge_refunded',
      eventId: event.id,
      objectId: object.id,
      objectKey: `${object.id}:${String(object.amount_refunded)}`,
      eventType: 'charge.refunded',
      paymentIntent: object.payment_intent,
      chargeId: object.id,
      customerId: object.customer,
      amount: object.amount_refunded,
      currency: object.currency,
      status: 'refunded',
      eventCreated: event.created,
      storedAt,
    },
  };
}

function recordDispute(
  event: StripeEventLike,
  eventType: HandledEvent,
  storedAt: number,
): Classified {
  const object = parse(dispute, event);
  return {
    action: 'record',
    row: {
      kind: 'dispute',
      eventId: event.id,
      objectId: object.id,
      objectKey: `${object.id}:${object.status}`,
      eventType,
      paymentIntent: object.payment_intent,
      chargeId: object.charge,
      customerId: null,
      amount: object.amount,
      currency: object.currency,
      status: object.status,
      eventCreated: event.created,
      storedAt,
    },
  };
}

/** A phone, name or other edit has no old email, and records nothing. */
function recordEmailChange(
  event: StripeEventLike,
  storedAt: number,
): Classified {
  const previous = event.data.previous_attributes;
  if (
    typeof previous !== 'object' ||
    previous === null ||
    !('email' in previous)
  ) {
    return { action: 'ignore', reason: 'the email did not change' };
  }
  const object = parse(customer, event);
  return {
    action: 'record',
    row: {
      kind: 'email_change',
      eventId: event.id,
      customerId: object.id,
      email: object.email,
      previousEmail: parse(emailEdit, event, previous).email,
      eventCreated: event.created,
      storedAt,
    },
  };
}

export function classify(event: StripeEventLike, storedAt: number): Classified {
  const eventType = event.type;
  if (!isHandled(eventType)) {
    return { action: 'ignore', reason: 'event type not handled' };
  }
  if (eventType.startsWith('checkout.session.')) {
    return recordSession(event, eventType, storedAt);
  }
  if (eventType.startsWith('refund.')) {
    return recordRefund(event, eventType, storedAt);
  }
  if (eventType === 'charge.refunded') {
    return recordChargeRefunded(event, storedAt);
  }
  if (eventType === 'customer.updated') {
    return recordEmailChange(event, storedAt);
  }
  return recordDispute(event, eventType, storedAt);
}
