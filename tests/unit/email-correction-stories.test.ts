import { fc, test } from '@fast-check/vitest';
import { describe, expect } from 'vitest';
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
 * a send refused or taken but not confirmed, a lost write, the poll down for a
 * day, hours and days passing). What must hold
 * is checked at every delivery and again once everything has settled.
 */

const BUYERS = [
  { sessionId: 'cs_1', customer: 'cus_1', email: 'ana@example.com' },
  { sessionId: 'cs_2', customer: 'cus_2', email: 'bo@example.com' },
] as const;
type Buyer = (typeof BUYERS)[number];

const DAY = 86_400;

const buyer = fc.constantFrom<Buyer>(...BUYERS);
const address = fc.constantFrom('checkout', 'right', 'third', 'Right');
const editSeenAfter = (lag: fc.Arbitrary<number>) =>
  fc.record({
    do: fc.constant('edit' as const),
    buyer,
    address,
    /** How long the poll was down before the record heard of it. */
    seenAfter: lag,
  });
const edit = editSeenAfter(fc.constantFrom(0, 0, 0, DAY + 60));
const refund = fc.record({ do: fc.constant('refund' as const), buyer });
/** What can happen while one Worker run is between two statements. */
const editNow = editSeenAfter(fc.constant(0));
const meanwhile = fc.oneof(editNow, editNow, refund);
const wait = fc.record({
  do: fc.constant('wait' as const),
  seconds: fc.constantFrom(2, 90, POLICY.leaseSeconds + 1, DAY / 2, DAY + 60),
});
const step = fc.oneof(
  {
    weight: 2,
    arbitrary: fc.record({
      do: fc.constant('pay' as const),
      buyer,
      daysAgo: fc.constantFrom(0, 0, 0, 3),
    }),
  },
  { weight: 3, arbitrary: edit },
  { weight: 1, arbitrary: refund },
  { weight: 2, arbitrary: wait },
  {
    weight: 2,
    arbitrary: fc.record({ do: fc.constant('drain' as const) }),
  },
  {
    weight: 3,
    arbitrary: fc.record({
      do: fc.constant('rough drain' as const),
      /** Which outcome write is lost, or none. */
      loses: fc.constantFrom(null, 'sent' as const, 'skipped' as const),
      sendFails: fc.constantFrom(
        null,
        'accepted-then-timeout' as const,
        'refused' as const,
      ),
      atClaim: fc.array(meanwhile, { maxLength: 2 }),
      drainsAgain: fc.boolean(),
    }),
  },
);
type Step = typeof step extends fc.Arbitrary<infer T> ? T : never;

/** Every rule the story broke, none when all held. */
async function tell(steps: readonly Step[]): Promise<string[]> {
  const ledger = memoryLedger();
  const store = memoryEmailStore();
  const time = clock();
  const sender = fakeSender(time.now);
  const broken: string[] = [];
  const paid = new Set<string>();
  const late = new Set<string>();
  const refunded = new Set<string>();
  const emails = new Map<string, string>(
    BUYERS.map((b) => [b.customer, b.email]),
  );
  let edits = 0;
  let lostWrites = 0;
  /** Set once a gap is long enough for a retry window to close. */
  const passed = { hours: false };

  const record = (event: Parameters<typeof recordEvent>[1]) =>
    recordEvent(ledger, event, NOW_MS);
  const currentOf = (who: Buyer): string =>
    (
      latestEmailChanges(ledger.rows).get(who.customer)?.email ?? who.email
    ).toLowerCase();

  const check = (message: Parameters<DrainDeps['sender']['send']>[0]) => {
    const who = BUYERS.find((b) =>
      message.idempotencyKey.split(':').includes(b.sessionId),
    );
    if (who && message.idempotencyKey.startsWith('corrected-')) {
      const to = message.to.join();
      if (to !== currentOf(who)) {
        broken.push(`sent to ${to}, replaced by ${currentOf(who)}`);
      }
      if (refunded.has(who.sessionId)) {
        broken.push(`sent to ${to} for a refunded booking`);
      }
    }
    // The first confirmation, and a correction back to checkout, share a key.
    if (who && message.idempotencyKey.startsWith('confirmation:')) {
      const to = message.to.join().toLowerCase();
      if (to !== currentOf(who)) {
        broken.push(`checkout ${to} tried, replaced by ${currentOf(who)}`);
      }
    }
  };
  const checking: DrainDeps['sender'] = {
    send: (message) => {
      check(message);
      return sender.send(message);
    },
  };
  const plain = drainDeps({ store, ledger, sender: checking }, time);
  const drain = () => drainDue(plain);

  const act = async (todo: Step): Promise<void> => {
    if (todo.do === 'pay') {
      const { sessionId } = todo.buyer;
      if (paid.has(sessionId)) return;
      paid.add(sessionId);
      if (todo.daysAgo > 0) late.add(sessionId);
      await record(
        bookingEvent({
          ...todo.buyer,
          created: time.now() - todo.daysAgo * DAY,
        }),
      );
      store.addIntent(sessionId, time.now());
    } else if (todo.do === 'edit') {
      const { customer, email: checkout } = todo.buyer;
      const [name] = checkout.split('@');
      const email =
        todo.address === 'checkout'
          ? checkout
          : `${String(name)}.${todo.address}@example.com`;
      const previous = emails.get(customer) ?? checkout;
      if (email === previous) return;
      emails.set(customer, email);
      time.advance(1);
      edits += 1;
      const event = customerEvent({
        customerId: customer,
        email,
        previous: { email: previous },
        created: time.now(),
        eventId: `evt_edit_${String(edits).padStart(3, '0')}`,
      });
      if (todo.seenAfter > POLICY.retryWindowSeconds) passed.hours = true;
      time.advance(todo.seenAfter);
      await record(event);
    } else if (todo.do === 'refund') {
      const { sessionId } = todo.buyer;
      if (!paid.has(sessionId)) return;
      refunded.add(sessionId);
      await record(
        refundEvent({
          paymentIntent: `pi_${sessionId}`,
          eventId: `evt_refund_${sessionId}`,
          refundId: `re_${sessionId}`,
        }),
      );
    } else if (todo.do === 'wait') {
      if (todo.seconds > POLICY.retryWindowSeconds) passed.hours = true;
      time.advance(todo.seconds);
    } else if (todo.do === 'drain') {
      await drain();
    } else {
      if (todo.sendFails === 'accepted-then-timeout') {
        sender.script(todo.sendFails);
      }
      // A refusal hits this drain's first send and never waits for a later one:
      // piled up, five of them would rightly end the attempts.
      let refuses = todo.sendFails === 'refused';
      const refusing: DrainDeps['sender'] = {
        send: (message) => {
          if (!refuses) return checking.send(message);
          refuses = false;
          check(message);
          return Promise.resolve({
            ok: false,
            retryable: true,
            reason: 'http-429',
          });
        },
      };
      let interrupted = false;
      let lost = false;
      await drainDue({
        ...plain,
        sender: refusing,
        store: {
          ...store,
          append: async (event: EmailLogEvent) => {
            if (!interrupted && event.event === 'claimed') {
              interrupted = true;
              for (const other of todo.atClaim) await act(other);
              if (todo.drainsAgain) await drain();
            }
            if (!lost && event.event === todo.loses && lostWrites < 2) {
              lost = true;
              lostWrites += 1;
              throw new Error('write lost');
            }
            return store.append(event);
          },
        },
      });
    }
  };

  for (const todo of steps) await act(todo);
  for (let round = 0; round < 6; round += 1) {
    time.advance(POLICY.leaseSeconds + 1);
    await drain();
  }

  const settled = await drain();
  if (settled.sent + settled.skipped + settled.failed + settled.retried > 0) {
    broken.push(`never settles: ${JSON.stringify(settled)}`);
  }
  const view = ledgerView(ledger.rows, {
    linkIds: [],
    workshop: WORKSHOP.stripeLookupKey,
  });
  for (const who of BUYERS) {
    const addresses = sender.delivered
      .filter((m) => m.idempotencyKey.split(':').includes(who.sessionId))
      .map((m) => m.to.join().toLowerCase());
    if (new Set(addresses).size !== addresses.length) {
      broken.push(`one address twice: ${addresses.join(', ')}`);
    }
    const attendee = view.attendees.find((a) => a.sessionId === who.sessionId);
    // After hours, retry windows and key and age limits may rightly have closed.
    if (attendee?.state !== 'paid' || passed.hours || late.has(who.sessionId)) {
      continue;
    }
    if (!addresses.includes(currentOf(who))) {
      broken.push(
        `${currentOf(who)} never got it, only ${addresses.join(', ')}`,
      );
    }
  }
  return broken;
}

/**
 * How a story starts: from nothing, or with a first confirmation that was tried
 * and not confirmed, where the paths through retries and keys begin.
 */
const opening = fc.constantFrom<Step[]>(
  [],
  ...(['accepted-then-timeout', 'refused'] as const).map(
    (sendFails): Step[] => [
      { do: 'pay', buyer: BUYERS[0], daysAgo: 0 },
      {
        do: 'rough drain',
        loses: null,
        sendFails,
        atClaim: [],
        drainsAgain: false,
      },
    ],
  ),
);

describe('any order of payments, edits, refunds, drains and faults', () => {
  test.prop(
    [opening, fc.array(step, { minLength: 6, maxLength: 16, size: 'max' })],
    {
      numRuns: 4000,
      // One seed, so a run is the same on every machine.
      seed: 642,
    },
  )(
    'sends each address once at most, never a replaced one, and settles',
    async (start, steps) => {
      expect(await tell([...start, ...steps])).toEqual([]);
    },
    60_000,
  );
});
