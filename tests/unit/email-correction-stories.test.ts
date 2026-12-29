import { describe, expect, it } from 'vitest';
import { drainDue, type DrainDeps } from '../../src/email/drain';
import { POLICY, type EmailLogEvent } from '../../src/email/ports';
import { latestEmailChanges, ledgerView } from '../../src/record/derive';
import { recordEvent } from '../../src/record/ingest';
import {
  WORKSHOP,
  bookingEvent,
  clock,
  drainDeps,
  fakeSender,
  memoryEmailStore,
} from './support/email';
import {
  NOW_MS,
  customerEvent,
  memoryLedger,
  refundEvent,
} from './support/record';

/**
 * Stories in random order: payments, edits, refunds and drains, with the
 * things that go wrong between them (a second drain at the moment of a claim,
 * a send taken but not confirmed, a lost write). What must hold is checked at
 * every delivery and again once everything has settled.
 */

const STORIES = 6000;
const STEPS = 14;

/** mulberry32: the same seed tells the same story. */
function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const BUYERS = [
  { sessionId: 'cs_1', customer: 'cus_1', email: 'ana@example.com' },
  { sessionId: 'cs_2', customer: 'cus_2', email: 'bo@example.com' },
] as const;
type Buyer = (typeof BUYERS)[number];

function must<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('the story is missing a value');
  return value;
}

async function story(seed: number): Promise<string[]> {
  const next = random(seed);
  const pick = <T>(items: readonly T[]): T =>
    must(items[Math.floor(next() * items.length)]);
  const ledger = memoryLedger();
  const store = memoryEmailStore();
  const sender = fakeSender();
  const time = clock();
  const broken: string[] = [];
  const paid = new Set<string>();
  const refunded = new Set<string>();
  const emails = new Map<string, string>(
    BUYERS.map((b) => [b.customer, b.email]),
  );
  let edits = 0;
  let lostWrites = 0;

  const record = (event: Parameters<typeof recordEvent>[1]) =>
    recordEvent(ledger, event, NOW_MS);
  const currentOf = (buyer: Buyer): string =>
    (
      latestEmailChanges(ledger.rows).get(buyer.customer)?.email ?? buyer.email
    ).toLowerCase();

  const checking: DrainDeps['sender'] = {
    send: (message) => {
      const buyer = must(
        BUYERS.find((b) =>
          message.idempotencyKey.split(':').includes(b.sessionId),
        ),
      );
      if (message.idempotencyKey.startsWith('corrected-confirmation:')) {
        const to = message.to.join();
        if (to !== currentOf(buyer)) {
          broken.push(`sent to ${to}, replaced by ${currentOf(buyer)}`);
        }
        if (refunded.has(buyer.sessionId)) {
          broken.push(`sent to ${to} for a refunded booking`);
        }
      }
      return sender.send(message);
    },
  };
  const plain = drainDeps({ store, ledger, sender: checking }, time);

  const pay = async (buyer: Buyer) => {
    if (paid.has(buyer.sessionId)) return;
    paid.add(buyer.sessionId);
    await record(bookingEvent({ ...buyer }));
    store.addIntent(buyer.sessionId, time.now());
  };
  const edit = async () => {
    const buyer = pick(BUYERS);
    const previous = must(emails.get(buyer.customer));
    const name = must(buyer.email.split('@')[0]);
    const email = pick([
      buyer.email,
      `${name}.right@example.com`,
      `${name}.third@example.com`,
      `${name.toUpperCase()}.Right@example.com`,
    ]);
    if (email === previous) return;
    emails.set(buyer.customer, email);
    time.advance(1);
    edits += 1;
    await record(
      customerEvent({
        customerId: buyer.customer,
        email,
        previous: { email: previous },
        created: time.now(),
        eventId: `evt_edit_${String(edits)}`,
      }),
    );
  };
  const refund = async () => {
    const buyer = pick(BUYERS);
    if (!paid.has(buyer.sessionId)) return;
    refunded.add(buyer.sessionId);
    await record(
      refundEvent({
        paymentIntent: `pi_${buyer.sessionId}`,
        eventId: `evt_refund_${buyer.sessionId}`,
        refundId: `re_${buyer.sessionId}`,
      }),
    );
  };
  const drain = () => drainDue(plain);

  /** A drain during which something else happens, or a write is lost. */
  const roughDrain = async () => {
    const trouble = pick(['meanwhile', 'unconfirmed', 'lost'] as const);
    if (trouble === 'unconfirmed') {
      sender.script('accepted-then-timeout');
      await drain();
      return;
    }
    let done = false;
    await drainDue({
      ...plain,
      store: {
        ...store,
        append: async (event: EmailLogEvent) => {
          if (!done && trouble === 'meanwhile' && event.event === 'claimed') {
            done = true;
            await pick([edit, edit, refund])();
            if (next() < 0.7) await drain();
          }
          if (
            !done &&
            trouble === 'lost' &&
            event.event !== 'claimed' &&
            lostWrites < 2
          ) {
            done = true;
            lostWrites += 1;
            throw new Error('write lost');
          }
          return store.append(event);
        },
      },
    });
  };

  for (let step = 0; step < STEPS; step += 1) {
    await pick([
      () => pay(pick(BUYERS)),
      edit,
      edit,
      refund,
      drain,
      roughDrain,
      roughDrain,
      () => {
        time.advance(pick([2, 90, POLICY.leaseSeconds]));
        return Promise.resolve();
      },
    ])();
  }
  for (let round = 0; round < 6; round += 1) {
    time.advance(POLICY.leaseSeconds + 1);
    await drain();
  }

  const view = ledgerView(ledger.rows, {
    linkIds: [],
    workshop: WORKSHOP.stripeLookupKey,
  });
  const got = sender.delivered.map((m) => ({
    sessionId: must(m.idempotencyKey.split(':')[1]),
    to: m.to.join().toLowerCase(),
  }));
  for (const buyer of BUYERS) {
    const mine = got.filter((g) => g.sessionId === buyer.sessionId);
    const addresses = mine.map((g) => g.to);
    if (new Set(addresses).size !== addresses.length) {
      broken.push(`one address twice: ${addresses.join(', ')}`);
    }
    const attendee = view.attendees.find(
      (a) => a.sessionId === buyer.sessionId,
    );
    if (attendee?.state !== 'paid') continue;
    if (!addresses.includes(currentOf(buyer))) {
      broken.push(
        `${currentOf(buyer)} never got it, only ${addresses.join(', ')}`,
      );
    }
  }
  return broken;
}

describe('any order of payments, edits, refunds, drains and faults', () => {
  it('sends each address at most once, never to a replaced one, and reaches the current one', async () => {
    const failures: string[] = [];
    for (let seed = 1; seed <= STORIES; seed += 1) {
      for (const line of await story(seed)) {
        failures.push(`seed ${String(seed)}: ${line}`);
      }
    }
    expect(failures.slice(0, 8)).toEqual([]);
  }, 120_000);
});
