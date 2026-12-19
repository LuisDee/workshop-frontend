import type { HandledEvent } from './events';

interface Common {
  readonly eventId: string;
  readonly objectId: string;
  /** What makes a second event a repeat. The object id for a session, the object id plus its state for a refund or a dispute. */
  readonly objectKey: string;
  readonly eventType: HandledEvent;
  readonly paymentIntent: string | null;
  readonly chargeId: string | null;
  readonly customerId: string | null;
  /** Minor units. */
  readonly amount: number;
  readonly currency: string;
  readonly status: string;
  /** Stripe's own time for the event, unix seconds. */
  readonly eventCreated: number;
  /** When we stored it, unix milliseconds. */
  readonly storedAt: number;
}

interface Buyer {
  readonly sessionId: string;
  readonly paymentLinkId: string | null;
  readonly buyerName: string | null;
  readonly buyerEmail: string | null;
  readonly instagram: string | null;
}

export interface PaymentRow extends Common, Buyer {
  readonly kind: 'payment';
}

export interface PaymentFailedRow extends Common, Buyer {
  readonly kind: 'payment_failed';
}

export interface RefundRow extends Common {
  readonly kind: 'refund';
}

export interface ChargeRefundedRow extends Common {
  readonly kind: 'charge_refunded';
}

export interface DisputeRow extends Common {
  readonly kind: 'dispute';
}

export type Row =
  PaymentRow | PaymentFailedRow | RefundRow | ChargeRefundedRow | DisputeRow;

export type RowKind = Row['kind'];

export const ROW_KINDS = [
  'payment',
  'payment_failed',
  'refund',
  'charge_refunded',
  'dispute',
] as const satisfies readonly RowKind[];
