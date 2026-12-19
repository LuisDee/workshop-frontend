import Stripe from 'stripe';
import { classify, UnreadableEvent } from './classify';
import type { Ledger } from './ledger';

export interface WebhookDeps {
  /** The endpoint's signing secret. Undefined when the Worker has none, which answers 500. */
  readonly secret: string | undefined;
  readonly ledger: Ledger;
  /** Unix milliseconds. */
  readonly now: () => number;
  /** Receives event ids and outcomes only, never a name, an email or a handle. */
  readonly log: (line: Record<string, unknown>) => void;
}

const crypto = Stripe.createSubtleCryptoProvider();

const reply = (status: number, body: string, headers: HeadersInit = {}) =>
  new Response(body, { status, headers });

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

    let classified;
    try {
      classified = classify(event, receivedAt);
    } catch (error) {
      deps.log({
        event: 'webhook',
        outcome: 'unreadable',
        eventId: event.id,
        eventType: event.type,
        reason: error instanceof UnreadableEvent ? 'shape' : 'internal',
      });
      return reply(500, 'unreadable');
    }
    if (classified.action === 'ignore') {
      deps.log({
        event: 'webhook',
        outcome: 'ignored',
        eventId: event.id,
        eventType: event.type,
      });
      return reply(200, 'ignored');
    }

    try {
      const outcome = await deps.ledger.append(classified.row);
      deps.log({
        event: 'webhook',
        outcome,
        eventId: event.id,
        eventType: event.type,
      });
      return reply(200, outcome);
    } catch {
      deps.log({
        event: 'webhook',
        outcome: 'ledger-error',
        eventId: event.id,
        eventType: event.type,
      });
      return reply(500, 'not stored');
    }
  };
}
