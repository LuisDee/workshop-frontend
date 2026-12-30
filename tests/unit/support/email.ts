import { readFileSync } from 'node:fs';
import { expect } from 'vitest';
import { parseOrganisers, type EmailAddress } from '../../../src/email/config';
import { createD1EmailStore } from '../../../src/email/store';
import type { DrainDeps } from '../../../src/email/drain';
import {
  type EmailKind,
  type EmailLogEvent,
  type EmailMessage,
  type EmailSender,
  type EmailStore,
  type SendResult,
  type TriggeredIntent,
  type TriggeredKind,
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

export type Script =
  | SendResult
  | 'accepted-then-throws'
  | 'accepted-then-timeout'
  | 'never-answers';

/** A repeated idempotency key with another body answers 409, as Resend does. */
export interface FakeSender extends EmailSender {
  readonly calls: EmailMessage[];
  readonly delivered: EmailMessage[];
  script(...steps: Script[]): void;
}

/** With a clock, a key is forgotten after a day, as Resend does. */
export function fakeSender(now?: () => number): FakeSender {
  const calls: EmailMessage[] = [];
  const delivered: EmailMessage[] = [];
  const ids = new Map<string, string>();
  const since = new Map<string, number>();
  const queue: Script[] = [];

  const accept = (message: EmailMessage): SendResult => {
    const first = since.get(message.idempotencyKey);
    if (now && first !== undefined && now() - first >= 86_400) {
      ids.delete(message.idempotencyKey);
    }
    const known = ids.get(message.idempotencyKey);
    if (known !== undefined) {
      const first = delivered.findLast(
        (m) => m.idempotencyKey === message.idempotencyKey,
      );
      const same =
        first !== undefined &&
        JSON.stringify(first.to) === JSON.stringify(message.to) &&
        first.subject === message.subject &&
        first.html === message.html &&
        first.text === message.text;
      return same
        ? { ok: true, providerId: known }
        : { ok: false, retryable: false, reason: 'http-409' };
    }
    const id = `msg_${String(delivered.length + 1)}`;
    ids.set(message.idempotencyKey, id);
    if (now) since.set(message.idempotencyKey, now());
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
  addIntent(sessionId: string, createdAt?: number, kind?: TriggeredKind): void;
}

export function memoryEmailStore(): MemoryEmailStore {
  const intentList: TriggeredIntent[] = [];
  const log: EmailLogEvent[] = [];
  return {
    log,
    addIntent: (sessionId, createdAt = NOW_S, kind = 'confirmation') => {
      intentList.push({ sessionId, kind, createdAt });
    },
    intents: () => Promise.resolve([...intentList]),
    events: () => Promise.resolve([...log]),
    append: (event) => {
      const which = (row: EmailLogEvent) =>
        row.kind === 'corrected-confirmation' ? row.address : row.kind;
      const taken = log.some(
        (row) =>
          row.sessionId === event.sessionId &&
          which(row) === which(event) &&
          row.seq === event.seq,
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
    organisers?: readonly EmailAddress[];
  },
  time: Clock,
  logs: Record<string, unknown>[] = [],
): DrainDeps {
  return {
    ...parts,
    organisers: parts.organisers ?? [],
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
  readonly customer?: string;
}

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
    ...(booking.customer === undefined ? {} : { customer: booking.customer }),
  });
}

export interface Stack {
  readonly ledger: Ledger;
  readonly store: EmailStore;
  readonly sender: FakeSender;
  readonly time: Clock;
  readonly logs: Record<string, unknown>[];
  readonly deps: DrainDeps;
  pay(booking: Booking): Promise<string>;
}

export const ORGANISERS = parseOrganisers(
  'steph@example.com,deja@example.com',
).organisers;

export function d1Stack(
  database: TestDatabase,
  organisers: readonly EmailAddress[] = [],
): Stack {
  const ledger = d1Ledger(database);
  const store = createD1EmailStore(database.db);
  const time = clock();
  const sender = fakeSender(time.now);
  const logs: Record<string, unknown>[] = [];
  return {
    ledger,
    store,
    sender,
    time,
    logs,
    deps: drainDeps({ store, ledger, sender, organisers }, time, logs),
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
  kind: EmailKind = 'confirmation',
): Promise<EmailLogEvent[]> =>
  (await store.events())
    .filter((event) => event.sessionId === sessionId && event.kind === kind)
    .sort((a, b) => a.seq - b.seq);

export const rowsOf = (events: readonly EmailLogEvent[]) =>
  events.map((event) => [event.event, event.reason] as const);
