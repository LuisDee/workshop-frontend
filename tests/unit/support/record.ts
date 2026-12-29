import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import Stripe from 'stripe';
import { vi } from 'vitest';
import { classify, type StripeEventLike } from '../../../src/record/classify';
import { createD1Ledger } from '../../../src/record/d1-ledger';
import { createD1RunLog } from '../../../src/record/d1-run-log';
import type { Ledger } from '../../../src/record/ledger';
import type { RunLog } from '../../../src/record/run-log';
import {
  isMoneyRow,
  type LedgerEntry,
  type Row,
} from '../../../src/record/row';
import { ledgerView, type WorkshopScope } from '../../../src/record/derive';
import { createWebhookHandler } from '../../../src/record/webhook';
import { fakeKey } from '../fake-keys';

export const WEBHOOK_SECRET = fakeKey('whsec_', 'unitTestSigningSecret1234');
export const OTHER_SECRET = fakeKey('whsec_', 'someOtherEndpointSecret5678');
export const NOW_MS = Date.UTC(2026, 11, 19, 12, 0, 0);
export const NOW_S = NOW_MS / 1000;

const MIGRATIONS = path.join(import.meta.dirname, '../../../migrations');

export function blockNetwork(): void {
  vi.stubGlobal('fetch', () => {
    throw new Error('the network is off in this test');
  });
}

export function statementsOf(sql: string): string[] {
  const statements: string[] = [];
  let buffer: string[] = [];
  for (const line of sql.split('\n')) {
    if (line.trim().startsWith('--') || line.trim() === '') continue;
    buffer.push(line);
    const inTrigger = /^\s*CREATE TRIGGER/i.test(buffer[0] ?? '');
    const done = inTrigger ? line.trim() === 'END;' : line.trim().endsWith(';');
    if (done) {
      statements.push(buffer.join('\n'));
      buffer = [];
    }
  }
  return statements;
}

export const migrationFiles = (): string[] =>
  readdirSync(MIGRATIONS)
    .filter((name) => name.endsWith('.sql'))
    .sort();

export const migrationSql = (file: string): string =>
  readFileSync(path.join(MIGRATIONS, file), 'utf8');

interface Statement {
  bind(...values: (string | number | null)[]): Statement;
  run(): Promise<{ meta: { changes: number } }>;
  all(): Promise<{ results: unknown[] }>;
  first<T = unknown>(): Promise<T | null>;
}

export interface TestDatabase {
  readonly db: { prepare(sql: string): Statement };
  reset(): Promise<void>;
  dispose(): Promise<void>;
}

export async function openDatabase(): Promise<TestDatabase> {
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: 'export default { fetch() { return new Response(""); } }',
      compatibilityDate: '2026-12-12',
      d1Databases: { DB: 'payment-record-test' },
    }),
  );
  const db = (await mf.getD1Database('DB')) as unknown as TestDatabase['db'];
  const reset = async () => {
    await db.prepare('DROP TABLE IF EXISTS correction_log').run();
    await db.prepare('DROP TABLE IF EXISTS email_changes').run();
    await db.prepare('DROP TABLE IF EXISTS email_log').run();
    await db.prepare('DROP TABLE IF EXISTS email_outbox').run();
    await db.prepare('DROP TABLE IF EXISTS payment_events').run();
    await db.prepare('DROP TABLE IF EXISTS reconcile_runs').run();
    for (const file of migrationFiles()) {
      for (const statement of statementsOf(migrationSql(file))) {
        await db.prepare(statement).run();
      }
    }
  };
  await reset();
  return { db, reset, dispose: () => mf.dispose() };
}

const stripe = new Stripe(fakeKey('sk_test_', 'unitOnlyNeverUsed'));

export const SCOPE: WorkshopScope = {
  linkIds: ['plink_early'],
  workshop: 'wk-test',
};

export const viewIn = (rows: readonly LedgerEntry[]) => ledgerView(rows, SCOPE);
export const attendeesIn = (rows: readonly LedgerEntry[]) =>
  viewIn(rows).attendees;

export interface Signing {
  readonly secret?: string;
  readonly timestamp?: number;
}

export async function signedRequest(
  event: unknown,
  signing: Signing = {},
  body?: string,
): Promise<Request> {
  const payload = JSON.stringify(event);
  const header = await stripe.webhooks.generateTestHeaderStringAsync({
    payload,
    secret: signing.secret ?? WEBHOOK_SECRET,
    timestamp: signing.timestamp ?? NOW_S,
  });
  return new Request('https://example.test/api/stripe/webhook', {
    method: 'POST',
    headers: { 'stripe-signature': header },
    body: body ?? payload,
  });
}

export interface Harness {
  readonly handler: (request: Request) => Promise<Response>;
  readonly logs: Record<string, unknown>[];
  deliver(event: unknown, signing?: Signing): Promise<Response>;
}

export function harness(
  ledger: Ledger,
  overrides: { secret?: string | undefined } = {},
): Harness {
  const logs: Record<string, unknown>[] = [];
  const handler = createWebhookHandler({
    secret: 'secret' in overrides ? overrides.secret : WEBHOOK_SECRET,
    ledger,
    now: () => NOW_MS,
    log: (line) => logs.push(line),
  });
  return {
    handler,
    logs,
    deliver: async (event, signing) =>
      handler(await signedRequest(event, signing)),
  };
}

export const d1Ledger = (database: TestDatabase): Ledger =>
  createD1Ledger(database.db);

export const d1RunLog = (database: TestDatabase): RunLog =>
  createD1RunLog(database.db);

export const rowOf = (event: StripeEventLike): Row => {
  const result = classify(event, NOW_MS);
  if (result.action !== 'record' || !isMoneyRow(result.row)) {
    throw new Error('expected a payment row');
  }
  return result.row;
};

let counter = 0;
const next = () => {
  counter += 1;
  return String(counter).padStart(6, '0');
};

export function sessionEvent(
  options: {
    type?: string;
    eventId?: string;
    sessionId?: string;
    paymentStatus?: string;
    created?: number;
    paymentIntent?: string | null;
    name?: string | null;
    email?: string | null;
    instagram?: string | null;
    amount?: number;
    paymentLink?: string | null;
    mode?: string;
    workshop?: string | null;
    testBooking?: boolean;
    customer?: string | null;
  } = {},
) {
  const sessionId = options.sessionId ?? `cs_test_${next()}`;
  return {
    id: options.eventId ?? `evt_${next()}`,
    object: 'event',
    type: options.type ?? 'checkout.session.completed',
    created: options.created ?? NOW_S - 10,
    data: {
      object: {
        id: sessionId,
        object: 'checkout.session',
        payment_status: options.paymentStatus ?? 'paid',
        payment_intent:
          options.paymentIntent === undefined
            ? `pi_${sessionId}`
            : options.paymentIntent,
        customer: options.customer ?? null,
        payment_link:
          options.paymentLink === undefined
            ? 'plink_early'
            : options.paymentLink,
        mode: options.mode ?? 'payment',
        metadata: {
          ...(options.testBooking === true ? { test_booking: 'true' } : {}),
          ...(options.workshop === null
            ? {}
            : { workshop: options.workshop ?? SCOPE.workshop }),
        },
        amount_subtotal: options.testBooking === true ? 6500 : undefined,
        amount_total: options.amount ?? 6500,
        currency: 'usd',
        customer_details: {
          name: options.name === undefined ? 'Ana Dancer' : options.name,
          email:
            options.email === undefined ? 'ana@example.test' : options.email,
        },
        custom_fields:
          options.instagram === null
            ? []
            : [
                {
                  key: 'instagram',
                  type: 'text',
                  text: { value: options.instagram ?? '@ana.dances' },
                },
              ],
      },
    },
  };
}

/**
 * What Stripe sends when a customer is edited. `previous` holds the old values
 * of the edited fields, so an email edit carries `previous.email`.
 */
export function customerEvent(options: {
  customerId: string;
  email: string | null;
  previous?: Record<string, unknown>;
  eventId?: string;
  created?: number;
}) {
  return {
    id: options.eventId ?? `evt_${next()}`,
    object: 'event',
    type: 'customer.updated',
    created: options.created ?? NOW_S - 5,
    data: {
      object: {
        id: options.customerId,
        object: 'customer',
        name: 'Ana Dancer',
        email: options.email,
      },
      ...(options.previous === undefined
        ? {}
        : { previous_attributes: options.previous }),
    },
  };
}

export function refundEvent(
  options: {
    type?: string;
    eventId?: string;
    refundId?: string;
    status?: string;
    amount?: number;
    paymentIntent?: string | null;
    charge?: string | null;
    created?: number;
  } = {},
) {
  return {
    id: options.eventId ?? `evt_${next()}`,
    object: 'event',
    type: options.type ?? 'refund.created',
    created: options.created ?? NOW_S - 5,
    data: {
      object: {
        id: options.refundId ?? `re_${next()}`,
        object: 'refund',
        amount: options.amount ?? 6500,
        currency: 'usd',
        status: options.status ?? 'succeeded',
        payment_intent:
          options.paymentIntent === undefined ? null : options.paymentIntent,
        charge: options.charge === undefined ? null : options.charge,
      },
    },
  };
}

export function chargeRefundedEvent(
  options: {
    eventId?: string;
    chargeId?: string;
    amountRefunded?: number;
    paymentIntent?: string | null;
    created?: number;
  } = {},
) {
  return {
    id: options.eventId ?? `evt_${next()}`,
    object: 'event',
    type: 'charge.refunded',
    created: options.created ?? NOW_S - 4,
    data: {
      object: {
        id: options.chargeId ?? `ch_${next()}`,
        object: 'charge',
        amount_refunded: options.amountRefunded ?? 6500,
        currency: 'usd',
        payment_intent:
          options.paymentIntent === undefined ? null : options.paymentIntent,
        customer: null,
      },
    },
  };
}

export function disputeEvent(
  options: {
    type?: string;
    eventId?: string;
    disputeId?: string;
    status?: string;
    paymentIntent?: string | null;
    charge?: string | null;
    created?: number;
  } = {},
) {
  return {
    id: options.eventId ?? `evt_${next()}`,
    object: 'event',
    type: options.type ?? 'charge.dispute.created',
    created: options.created ?? NOW_S - 3,
    data: {
      object: {
        id: options.disputeId ?? `dp_${next()}`,
        object: 'dispute',
        amount: 6500,
        currency: 'usd',
        status: options.status ?? 'needs_response',
        payment_intent:
          options.paymentIntent === undefined ? null : options.paymentIntent,
        charge: options.charge === undefined ? null : options.charge,
      },
    },
  };
}

const sameFact = (a: LedgerEntry, b: LedgerEntry): boolean =>
  a.eventId === b.eventId ||
  (isMoneyRow(a) &&
    isMoneyRow(b) &&
    a.objectKey === b.objectKey &&
    a.eventType === b.eventType);

export function memoryLedger(): Ledger & { readonly rows: LedgerEntry[] } {
  const rows: LedgerEntry[] = [];
  return {
    rows,
    append(row) {
      const seen = rows.some((stored) => sameFact(stored, row));
      if (!seen) rows.push(row);
      return Promise.resolve(seen ? 'duplicate' : 'inserted');
    },
    all: () => Promise.resolve([...rows]),
  };
}
