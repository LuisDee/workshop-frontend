import { readFileSync } from 'node:fs';
import { expect } from 'vitest';
import { createD1EmailStore } from '../../../src/email/store';
import type { DrainDeps } from '../../../src/email/drain';
import {
  EMAIL_KIND,
  type EmailLogEvent,
  type EmailMessage,
  type EmailSender,
  type EmailStore,
  type Intent,
  type SendResult,
} from '../../../src/email/ports';
import {
  siteSchema,
  workshopSchema,
  type Site,
  type Workshop,
} from '../../../src/lib/content-schema';
import type { Ledger } from '../../../src/record/ledger';
import { recordEvent } from '../../../src/record/ingest';
import {
  NOW_MS,
  NOW_S,
  d1Ledger,
  sessionEvent,
  type TestDatabase,
} from './record';

const content = (file: string): unknown =>
  JSON.parse(
    readFileSync(
      new URL(`../../../src/content/${file}`, import.meta.url),
      'utf8',
    ),
  );

export const WORKSHOP: Workshop = workshopSchema.parse(
  content('workshops/beginner-heels-workshop.json'),
);
export const SITE: Site = siteSchema.parse(content('site.json'));

/** What the provider does with one call. A plain `SendResult` is a refusal or an acceptance as given. */
export type Script =
  | SendResult
  | 'accepted-then-throws'
  | 'accepted-then-timeout'
  | 'never-answers';

/**
 * A provider that behaves like Resend about the idempotency key: the same key
 * with the same message is accepted once and answers with the first id, the
 * same key with another message answers 409.
 */
export interface FakeSender extends EmailSender {
  /** Every call, in order. */
  readonly calls: EmailMessage[];
  /** The emails the provider holds: one per accepted idempotency key. */
  readonly delivered: EmailMessage[];
  script(...steps: Script[]): void;
}

export function fakeSender(): FakeSender {
  const calls: EmailMessage[] = [];
  const delivered: EmailMessage[] = [];
  const ids = new Map<string, string>();
  const queue: Script[] = [];

  const accept = (message: EmailMessage): SendResult => {
    const known = ids.get(message.idempotencyKey);
    if (known !== undefined) {
      const first = delivered.find(
        (m) => m.idempotencyKey === message.idempotencyKey,
      );
      const same =
        first?.to === message.to &&
        first.subject === message.subject &&
        first.html === message.html &&
        first.text === message.text;
      return same
        ? { ok: true, providerId: known }
        : { ok: false, retryable: false, reason: 'http-409' };
    }
    const id = `msg_${String(delivered.length + 1)}`;
    ids.set(message.idempotencyKey, id);
    delivered.push(message);
    return { ok: true, providerId: id };
  };

  return {
    calls,
    delivered,
    script: (...steps) => {
      queue.push(...steps);
    },
    send(message) {
      calls.push(message);
      const step = queue.shift();
      if (step === undefined) return Promise.resolve(accept(message));
      if (step === 'never-answers')
        return new Promise<SendResult>(() => undefined);
      if (step === 'accepted-then-throws') {
        accept(message);
        return Promise.reject(new Error('connection reset'));
      }
      if (step === 'accepted-then-timeout') {
        accept(message);
        return Promise.resolve({
          ok: false,
          retryable: true,
          reason: 'timeout',
        });
      }
      return Promise.resolve(step);
    },
  };
}

export interface MemoryEmailStore extends EmailStore {
  readonly log: EmailLogEvent[];
  addIntent(sessionId: string, createdAt?: number): void;
}

/** The same contract as the D1 store: one row per (session, kind, seq). */
export function memoryEmailStore(): MemoryEmailStore {
  const intentList: Intent[] = [];
  const log: EmailLogEvent[] = [];
  return {
    log,
    addIntent: (sessionId, createdAt = NOW_S) => {
      intentList.push({ sessionId, kind: EMAIL_KIND, createdAt });
    },
    intents: () => Promise.resolve([...intentList]),
    events: () => Promise.resolve([...log]),
    append: (event) => {
      const taken = log.some(
        (row) => row.sessionId === event.sessionId && row.seq === event.seq,
      );
      if (!taken) log.push(event);
      return Promise.resolve(taken ? 'taken' : 'inserted');
    },
  };
}

export interface Clock {
  now: () => number;
  set(seconds: number): void;
  advance(seconds: number): void;
}

export function clock(start = NOW_S): Clock {
  let current = start;
  return {
    now: () => current,
    set: (seconds) => {
      current = seconds;
    },
    advance: (seconds) => {
      current += seconds;
    },
  };
}

export function drainDeps(
  parts: {
    store: EmailStore;
    ledger: Ledger;
    sender: EmailSender;
  },
  time: Clock,
  logs: Record<string, unknown>[] = [],
): DrainDeps {
  return {
    ...parts,
    workshop: WORKSHOP,
    site: SITE,
    now: time.now,
    log: (line) => logs.push(line),
  };
}

export interface Booking {
  readonly sessionId: string;
  readonly eventId?: string;
  readonly type?: string;
  readonly name?: string | null;
  readonly email?: string | null;
  readonly instagram?: string | null;
  readonly workshop?: string | null;
  readonly mode?: string;
  readonly created?: number;
  readonly amount?: number;
}

/** A Stripe checkout event for this workshop, at a made-up buyer. */
export function bookingEvent(booking: Booking) {
  return sessionEvent({
    sessionId: booking.sessionId,
    ...(booking.eventId === undefined ? {} : { eventId: booking.eventId }),
    ...(booking.type === undefined ? {} : { type: booking.type }),
    ...(booking.name === undefined ? {} : { name: booking.name }),
    email: booking.email === undefined ? 'ana@example.com' : booking.email,
    ...(booking.instagram === undefined
      ? {}
      : { instagram: booking.instagram }),
    workshop:
      booking.workshop === undefined
        ? WORKSHOP.stripeLookupKey
        : booking.workshop,
    ...(booking.mode === undefined ? {} : { mode: booking.mode }),
    ...(booking.created === undefined ? {} : { created: booking.created }),
    ...(booking.amount === undefined ? {} : { amount: booking.amount }),
  });
}

export interface Stack {
  readonly ledger: Ledger;
  readonly store: EmailStore;
  readonly sender: FakeSender;
  readonly time: Clock;
  readonly logs: Record<string, unknown>[];
  readonly deps: DrainDeps;
  /** Store a booking the way the webhook does. */
  pay(booking: Booking): Promise<string>;
}

/** The real migrations in Miniflare, the real ledger and email store, a fake provider. */
export function d1Stack(database: TestDatabase): Stack {
  const ledger = d1Ledger(database);
  const store = createD1EmailStore(database.db);
  const sender = fakeSender();
  const time = clock();
  const logs: Record<string, unknown>[] = [];
  return {
    ledger,
    store,
    sender,
    time,
    logs,
    deps: drainDeps({ store, ledger, sender }, time, logs),
    pay: (booking) =>
      recordEvent(ledger, bookingEvent(booking), NOW_MS).then((outcome) => {
        expect(['inserted', 'duplicate']).toContain(outcome);
        return outcome;
      }),
  };
}

export const eventsFor = async (
  store: EmailStore,
  sessionId: string,
): Promise<EmailLogEvent[]> =>
  (await store.events())
    .filter((event) => event.sessionId === sessionId)
    .sort((a, b) => a.seq - b.seq);

export const rowsOf = (events: readonly EmailLogEvent[]) =>
  events.map((event) => [event.event, event.reason] as const);
