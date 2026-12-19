import { fc, test } from '@fast-check/vitest';
import { describe, expect, it } from 'vitest';
import type { Row } from '../../src/record/row';
import {
  chargeRefundedEvent,
  refundEvent,
  rowOf,
  sessionEvent,
  viewIn,
} from './support/record';

const PAID = 6500;
const T0 = 1000;

type Outcome = 'succeeded' | 'failed' | 'canceled' | 'pending';

interface Refund {
  readonly id: string;
  readonly amount: number;
  readonly outcome: Outcome;
  readonly startedAt: number;
  readonly settledAt: number;
  readonly failureEvent: 'refund.failed' | 'refund.updated';
}

interface Story {
  readonly refunds: readonly Refund[];
  readonly snapshotTimes: readonly number[];
}

const refundSpec = fc.record({
  amount: fc.constantFrom(500, 1000, 2000, 6500),
  outcome: fc.constantFrom<Outcome>(
    'succeeded',
    'failed',
    'canceled',
    'pending',
  ),
  startedAt: fc.integer({ min: 0, max: 3 }),
  settledAfter: fc.integer({ min: 0, max: 2 }),
  failureEvent: fc.constantFrom('refund.failed', 'refund.updated'),
});

const story: fc.Arbitrary<Story> = fc.record({
  refunds: fc.array(refundSpec, { minLength: 1, maxLength: 4 }).map((specs) =>
    specs.map((s, i): Refund => ({
      id: `re_${String(i)}`,
      amount: s.amount,
      outcome: s.outcome,
      startedAt: T0 + s.startedAt,
      settledAt: T0 + s.startedAt + s.settledAfter,
      failureEvent: s.failureEvent,
    })),
  ),
  snapshotTimes: fc.array(fc.integer({ min: 0, max: 5 }), { maxLength: 3 }),
});

const isVoid = (outcome: Outcome) =>
  outcome === 'failed' || outcome === 'canceled';

/** What Stripe's charge reports at second `at`: every refund that exists and is not void by then. */
function chargeTotalAt(refunds: readonly Refund[], at: number): number {
  return refunds
    .filter(
      (r) => r.startedAt <= at && !(isVoid(r.outcome) && r.settledAt <= at),
    )
    .reduce((total, r) => total + r.amount, 0);
}

function eventsOf(s: Story): unknown[] {
  const events: unknown[] = [];
  let n = 0;
  const id = () => `evt_${String((n += 1))}`;
  const common = (r: Refund) => ({ refundId: r.id, paymentIntent: 'pi_cs_1' });
  for (const r of s.refunds) {
    const settles = r.outcome !== 'pending';
    events.push(
      refundEvent({
        ...common(r),
        eventId: id(),
        amount: r.amount,
        type: 'refund.created',
        status: 'pending',
        created: r.startedAt,
      }),
    );
    if (!settles) continue;
    events.push(
      refundEvent({
        ...common(r),
        eventId: id(),
        amount: r.amount,
        type: isVoid(r.outcome) ? r.failureEvent : 'refund.updated',
        status: r.outcome,
        created: r.settledAt,
      }),
    );
  }
  s.snapshotTimes.forEach((offset, i) => {
    const at = T0 + offset;
    events.push(
      chargeRefundedEvent({
        eventId: `evt_snap_${String(i)}`,
        chargeId: 'ch_1',
        paymentIntent: 'pi_cs_1',
        amountRefunded: chargeTotalAt(s.refunds, at),
        created: at,
      }),
    );
  });
  return events;
}

const referenceRefunded = (s: Story): number =>
  Math.min(
    PAID,
    s.refunds
      .filter((r) => !isVoid(r.outcome))
      .reduce((total, r) => total + r.amount, 0),
  );

function stateOf(refunded: number) {
  if (refunded <= 0) return 'paid';
  return refunded >= PAID ? 'refunded' : 'part_refunded';
}

/** The ledger as the webhook builds it: one row for a repeated event id or object key and type. */
function stored(events: readonly unknown[], order: readonly number[]): Row[] {
  const rows: Row[] = [];
  for (const index of order) {
    const event = events[index];
    if (event === undefined) continue;
    const row = rowOf(event as Parameters<typeof rowOf>[0]);
    const twin = rows.some(
      (r) =>
        r.eventId === row.eventId ||
        (r.objectKey === row.objectKey && r.eventType === row.eventType),
    );
    if (!twin) rows.push(row);
  }
  return rows;
}

const PAYMENT = rowOf(sessionEvent({ sessionId: 'cs_1' }));

function readBack(rows: readonly Row[]) {
  const [place] = viewIn([PAYMENT, ...rows]).attendees;
  return { state: place?.state, refunded: place?.refundedAmount };
}

function permutations<T>(items: readonly T[]): T[][] {
  if (items.length <= 1) return [[...items]];
  return items.flatMap((item, i) =>
    permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [
      item,
      ...rest,
    ]),
  );
}

describe('what a buyer got back is the sum of their refunds, in every order', () => {
  it('reads part_refunded 1000 after a full refund failed and a smaller one followed, in every order', () => {
    const events = [
      refundEvent({
        eventId: 'evt_a1',
        refundId: 're_full',
        paymentIntent: 'pi_cs_1',
        amount: 6500,
        type: 'refund.created',
        status: 'pending',
        created: 1000,
      }),
      chargeRefundedEvent({
        eventId: 'evt_a2',
        chargeId: 'ch_1',
        paymentIntent: 'pi_cs_1',
        amountRefunded: 6500,
        created: 1000,
      }),
      refundEvent({
        eventId: 'evt_a3',
        refundId: 're_full',
        paymentIntent: 'pi_cs_1',
        amount: 6500,
        type: 'refund.failed',
        status: 'failed',
        created: 1001,
      }),
      refundEvent({
        eventId: 'evt_a4',
        refundId: 're_part',
        paymentIntent: 'pi_cs_1',
        amount: 1000,
        type: 'refund.created',
        status: 'succeeded',
        created: 1002,
      }),
      chargeRefundedEvent({
        eventId: 'evt_a5',
        chargeId: 'ch_1',
        paymentIntent: 'pi_cs_1',
        amountRefunded: 1000,
        created: 1003,
      }),
    ];
    const order = events.map((_, i) => i);
    for (const arrival of permutations(order)) {
      expect(readBack(stored(events, [...arrival, ...arrival]))).toEqual({
        state: 'part_refunded',
        refunded: 1000,
      });
    }
  });

  it('reads the same when the last charge total comes one second after its refund.created', () => {
    const events = [
      refundEvent({
        eventId: 'evt_b1',
        refundId: 're_full',
        paymentIntent: 'pi_cs_1',
        amount: 6500,
        status: 'pending',
        created: 1000,
      }),
      chargeRefundedEvent({
        eventId: 'evt_b2',
        chargeId: 'ch_1',
        paymentIntent: 'pi_cs_1',
        amountRefunded: 6500,
        created: 1000,
      }),
      refundEvent({
        eventId: 'evt_b3',
        refundId: 're_full',
        paymentIntent: 'pi_cs_1',
        amount: 6500,
        type: 'refund.failed',
        status: 'failed',
        created: 1000,
      }),
      refundEvent({
        eventId: 'evt_b4',
        refundId: 're_part',
        paymentIntent: 'pi_cs_1',
        amount: 1000,
        status: 'succeeded',
        created: 1001,
      }),
      chargeRefundedEvent({
        eventId: 'evt_b5',
        chargeId: 'ch_1',
        paymentIntent: 'pi_cs_1',
        amountRefunded: 1000,
        created: 1002,
      }),
    ];
    for (const arrival of permutations(events.map((_, i) => i))) {
      expect(readBack(stored(events, arrival))).toEqual({
        state: 'part_refunded',
        refunded: 1000,
      });
    }
  });

  it('shows paid again when the only refund failed, whatever the charge total once said', () => {
    const events = [
      refundEvent({
        eventId: 'evt_c1',
        refundId: 're_full',
        paymentIntent: 'pi_cs_1',
        status: 'pending',
        created: 1000,
      }),
      chargeRefundedEvent({
        eventId: 'evt_c2',
        chargeId: 'ch_1',
        paymentIntent: 'pi_cs_1',
        amountRefunded: 6500,
        created: 1001,
      }),
      refundEvent({
        eventId: 'evt_c3',
        refundId: 're_full',
        paymentIntent: 'pi_cs_1',
        type: 'refund.failed',
        status: 'failed',
        created: 1001,
      }),
    ];
    for (const arrival of permutations(events.map((_, i) => i))) {
      expect(readBack(stored(events, arrival))).toEqual({
        state: 'paid',
        refunded: 0,
      });
    }
  });

  it('counts the same refund once however many of its events repeat', () => {
    const events = [
      refundEvent({
        eventId: 'evt_d1',
        refundId: 're_1',
        amount: 1000,
        paymentIntent: 'pi_cs_1',
      }),
    ];
    expect(readBack(stored(events, [0, 0, 0]))).toEqual({
      state: 'part_refunded',
      refunded: 1000,
    });
  });

  test.prop(
    [story, fc.array(fc.nat(), { minLength: 0, maxLength: 12 }), fc.integer()],
    { numRuns: 400 },
  )(
    'once every event is in, any order and any repetition equals the plain sum of the refunds that did not fail',
    (s, repeats, seed) => {
      const events = eventsOf(s);
      const all = events.map((_, i) => i);
      const shift = Math.abs(seed) % events.length;
      const rotated = [...all.slice(shift), ...all.slice(0, shift)];
      const expected = referenceRefunded(s);
      const reference = { state: stateOf(expected), refunded: expected };
      const orders = [
        all,
        [...all].reverse(),
        rotated,
        [...all, ...repeats.map((n) => n % events.length)],
        [...[...all].reverse(), ...repeats.map((n) => n % events.length)],
      ];
      for (const order of orders) {
        expect(readBack(stored(events, order))).toEqual(reference);
      }
    },
  );

  test.prop([story.map((s) => ({ ...s, refunds: s.refunds.slice(0, 3) }))], {
    numRuns: 120,
  })('every permutation of a small story ends the same', (s) => {
    const events = eventsOf(s);
    const expected = referenceRefunded(s);
    for (const arrival of permutations(events.map((_, i) => i)).slice(0, 720)) {
      expect(readBack(stored(events, arrival))).toEqual({
        state: stateOf(expected),
        refunded: expected,
      });
    }
  });

  test.prop(
    [
      fc.array(
        fc.record({
          at: fc.integer({ min: 0, max: 4 }),
          amount: fc.constantFrom(500, 1000, 2000, 6500),
        }),
        { minLength: 1, maxLength: 4 },
      ),
    ],
    { numRuns: 200 },
  )(
    'with no refund object at all the newest charge total is the answer, in every order',
    (snapshots) => {
      let running = 0;
      const ordered = [...snapshots].sort((a, b) => a.at - b.at);
      const events = ordered.map((snap, i) => {
        running = Math.max(running, snap.amount);
        return chargeRefundedEvent({
          eventId: `evt_s${String(i)}`,
          chargeId: 'ch_1',
          paymentIntent: 'pi_cs_1',
          amountRefunded: running,
          created: T0 + snap.at,
        });
      });
      const expected = Math.min(PAID, running);
      for (const arrival of permutations(events.map((_, i) => i)).slice(
        0,
        120,
      )) {
        expect(readBack(stored(events, arrival))).toEqual({
          state: stateOf(expected),
          refunded: expected,
        });
      }
    },
  );
});
