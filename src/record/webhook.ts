import Stripe from 'stripe';
import { UnreadableEvent } from './classify';
import { describeFailure } from './failure-reason';
import {
  LedgerFailure,
  changesEmail,
  paidSessionId,
  recordEvent,
} from './ingest';
import type { Ledger } from './ledger';

export interface WebhookDeps {
  readonly secret: string | undefined;
  readonly ledger: Ledger;
  readonly now: () => number;
  readonly log: (line: Record<string, unknown>) => void;
  /** Runs after a payment is stored or seen again. Its failure never changes the answer to Stripe. */
  readonly afterStored?: (event: { sessionId: string }) => void | Promise<void>;
  /** The same, after an edit of a customer's email. */
  readonly afterEmailChange?: () => void | Promise<void>;
  /** Keeps the Worker alive for the hook after the answer is sent. */
  readonly waitUntil?: (work: Promise<unknown>) => void;
}

const crypto = Stripe.createSubtleCryptoProvider();

const reply = (status: number, body: string, headers: HeadersInit = {}) =>
  new Response(body, { status, headers });

interface Followup {
  readonly run: () => void | Promise<void>;
  /** What a failure log line says beside the event id. */
  readonly about: { readonly sessionId?: string };
}

function followupOf(
  deps: WebhookDeps,
  event: Stripe.Event,
): Followup | undefined {
  const { afterStored, afterEmailChange } = deps;
  const sessionId = paidSessionId(event);
  if (sessionId !== undefined) {
    return afterStored === undefined
      ? undefined
      : { run: () => afterStored({ sessionId }), about: { sessionId } };
  }
  return afterEmailChange !== undefined && changesEmail(event)
    ? { run: afterEmailChange, about: {} }
    : undefined;
}

function startFollowup(deps: WebhookDeps, event: Stripe.Event): void {
  const followup = followupOf(deps, event);
  if (followup === undefined) return;
  const work = (async () => {
    await followup.run();
  })().catch((error: unknown) => {
    deps.log({
      event: 'webhook',
      outcome: 'after-stored-failed',
      eventId: event.id,
      ...followup.about,
      reason: describeFailure(error),
    });
  });
  try {
    deps.waitUntil?.(work);
  } catch (error) {
    deps.log({
      event: 'webhook',
      outcome: 'wait-until-failed',
      eventId: event.id,
      ...followup.about,
      reason: describeFailure(error),
    });
  }
}

export function createWebhookHandler(deps: WebhookDeps) {
  return async (request: Request): Promise<Response> => {
    if (request.method !== 'POST') {
      return reply(405, 'method not allowed', { allow: 'POST' });
    }
    if (deps.secret === undefined || deps.secret === '') {
      deps.log({ event: 'webhook', outcome: 'no-secret' });
      return reply(500, 'not configured');
    }

    const receivedAt = deps.now();
    const raw = await request.text();
    const signature = request.headers.get('stripe-signature');
    let event: Stripe.Event;
    try {
      if (signature === null) throw new Error('no signature');
      event = await Stripe.webhooks.constructEventAsync(
        raw,
        signature,
        deps.secret,
        undefined,
        crypto,
        receivedAt,
      );
    } catch {
      deps.log({ event: 'webhook', outcome: 'bad-signature' });
      return reply(400, 'invalid');
    }

    let outcome;
    try {
      outcome = await recordEvent(deps.ledger, event, receivedAt);
    } catch (error) {
      if (error instanceof LedgerFailure) {
        deps.log({
          event: 'webhook',
          outcome: 'ledger-error',
          eventId: event.id,
          eventType: event.type,
        });
        return reply(500, 'not stored');
      }
      deps.log({
        event: 'webhook',
        outcome: 'unreadable',
        eventId: event.id,
        eventType: event.type,
        reason: error instanceof UnreadableEvent ? 'shape' : 'internal',
      });
      return reply(500, 'unreadable');
    }
    deps.log({
      event: 'webhook',
      outcome,
      eventId: event.id,
      eventType: event.type,
    });
    if (outcome !== 'ignored') startFollowup(deps, event);
    return reply(200, outcome);
  };
}
