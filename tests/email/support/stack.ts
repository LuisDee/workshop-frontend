import Stripe from 'stripe';
import { buildEmailRuntime } from '../../../src/email/runtime';
import { createD1Ledger } from '../../../src/record/d1-ledger';
import { createWebhookHandler } from '../../../src/record/webhook';
import { sessionEvent, openDatabase } from '../../unit/support/record';
import { WORKSHOP } from '../../unit/support/email';
import { fakeKey } from '../../unit/fake-keys';

export const FROM = 'workshop@example.com';
export const REPLY_TO = 'hello@example.com';

const stripe = new Stripe(fakeKey('sk_test_', 'notUsedOnlyForSigning'));

export interface BookingOptions {
  readonly sessionId: string;
  readonly eventId?: string;
  readonly type?: string;
  readonly name?: string | null;
  readonly email?: string | null;
  readonly instagram?: string | null;
  readonly amount?: number;
}

/** A made-up paid booking for the one workshop in the content folder, stamped now. */
export function bookingEvent(options: BookingOptions) {
  return sessionEvent({
    workshop: WORKSHOP.stripeLookupKey,
    created: Math.floor(Date.now() / 1000) - 5,
    email: 'ana@example.com',
    ...options,
  });
}

export interface Stack {
  readonly db: Awaited<ReturnType<typeof openDatabase>>;
  /** Signs the event with the stack's own secret, posts it to the real handler and waits for the work it left for waitUntil. */
  deliver(event: unknown): Promise<Response>;
  /** What the handler logged, for tests that look for a leaked address. */
  readonly logs: Record<string, unknown>[];
  dispose(): Promise<void>;
}

/**
 * The webhook route's own wiring, minus the Cloudflare imports: the real
 * handler, a real D1 with the real migrations, the real email runtime with the
 * catcher adapter pointed at `mailpitUrl`.
 */
export async function buildStack(options: {
  readonly mailpitUrl: string;
  readonly signingSecret: string;
}): Promise<Stack> {
  const database = await openDatabase();
  const logs: Record<string, unknown>[] = [];
  const log = (line: Record<string, unknown>) => logs.push(line);
  const email = buildEmailRuntime(
    {
      DB: database.db,
      EMAIL_MODE: 'catcher',
      MAILPIT_URL: options.mailpitUrl,
      EMAIL_FROM: FROM,
      EMAIL_REPLY_TO: REPLY_TO,
    },
    { log },
  );
  if (email.mode !== 'catcher') {
    throw new Error(`the email runtime came up as ${email.mode}, not catcher`);
  }
  const pending: Promise<unknown>[] = [];
  const handler = createWebhookHandler({
    secret: options.signingSecret,
    ledger: createD1Ledger(database.db),
    now: () => Date.now(),
    log,
    afterStored: async ({ sessionId }) => {
      await email.drainSession(sessionId);
    },
    waitUntil: (work) => {
      pending.push(work);
    },
  });
  return {
    db: database,
    logs,
    async deliver(event) {
      const payload = JSON.stringify(event);
      const header = await stripe.webhooks.generateTestHeaderStringAsync({
        payload,
        secret: options.signingSecret,
        timestamp: Math.floor(Date.now() / 1000),
      });
      const response = await handler(
        new Request('https://example.test/api/stripe/webhook', {
          method: 'POST',
          headers: { 'stripe-signature': header },
          body: payload,
        }),
      );
      await Promise.all(pending.splice(0));
      return response;
    },
    dispose: () => database.dispose(),
  };
}
