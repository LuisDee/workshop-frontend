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

/**
 * Every status path a refund can take. Stripe documents five statuses: pending,
 * requires_action, succeeded, failed and canceled. A bank refund can succeed
 * and then fail. `mystery` stands for a status this code has never heard of: a
 * later API version may add one, and it must read as the newest word on the
 * refund, never as an older one.
 */
const PATHS: readonly (readonly string[])[] = [
  ['pending'],
  ['succeeded'],
  ['failed'],
  ['pending', 'requires_action'],
  ['pending', 'succeeded'],
  ['pending', 'failed'],
  ['pending', 'canceled'],
  ['pending', 'requires_action', 'succeeded'],
  ['pending', 'requires_action', 'failed'],
  ['pending', 'requires_action', 'canceled'],
  ['pending', 'requires_action', 'pending'],
  ['pending', 'requires_action', 'pending', 'succeeded'],
  ['pending', 'succeeded', 'failed'],
  ['pending', 'requires_action', 'succeeded', 'failed'],
  ['mystery'],
  ['pending', 'mystery'],
  ['pending', 'succeeded', 'mystery'],
  ['pending', 'failed', 'mystery'],
];

const LEVEL: Readonly<Record<string, number>> = {
  pending: 0,
  requires_action: 1,
  succeeded: 2,
  failed: 3,
  canceled: 3,
  mystery: 4,
};

interface Step {
  readonly status: string;
  readonly at: number;
  readonly type: string;
}

interface Refund {
  readonly id: string;
  readonly amount: number;
  readonly steps: readonly Step[];
}

interface Story {
  readonly refunds: readonly Refund[];
  readonly snapshotTimes: readonly number[];
}

const isVoid = (status: string) => status === 'failed' || status === 'canceled';

/**
 * Stripe gives a refund's events no order inside one second, so a path whose
 * next word is older than the last, or follows a `refund.failed` event, waits
 * at least a second. Every other step may land in the same second.
 */
function stepsOf(
  path: readonly string[],
  start: number,
  gaps: readonly number[],
  failureEvent: string,
): Step[] {
  const steps: Step[] = [];
  let at = T0 + start;
  path.forEach((status, i) => {
    const previous = steps[i - 1];
    if (previous !== undefined) {
      const mustWait =
        previous.type === 'refund.failed' ||
        (LEVEL[status] ?? 0) < (LEVEL[previous.status] ?? 0);
      at += Math.max(gaps[i - 1] ?? 0, mustWait ? 1 : 0);
    }
    steps.push({
      status,
      at,
      type:
        i === 0
          ? 'refund.created'
          : isVoid(status)
            ? failureEvent
            : 'refund.updated',
    });
  });
  return steps;
}

const refundSpec = fc.record({
  amount: fc.constantFrom(500, 1000, 2000, 6500),
  path: fc.constantFrom(...PATHS),
  start: fc.integer({ min: 0, max: 3 }),
  gaps: fc.array(fc.integer({ min: 0, max: 2 }), {
    minLength: 3,
    maxLength: 3,
  }),
  failureEvent: fc.constantFrom('refund.failed', 'refund.updated'),
});

const story: fc.Arbitrary<Story> = fc.record({
  refunds: fc.array(refundSpec, { minLength: 1, maxLength: 4 }).map((specs) =>
    specs.map((s, i): Refund => ({
      id: `re_${String(i)}`,
      amount: s.amount,
      steps: stepsOf(s.path, s.start, s.gaps, s.failureEvent),
    })),
  ),
  snapshotTimes: fc.array(fc.integer({ min: 0, max: 5 }), { maxLength: 3 }),
});

const finalStatus = (r: Refund): string => r.steps.at(-1)?.status ?? 'pending';

/** What Stripe's charge reports at second `at`: every refund that exists and is not void by then. */
function chargeTotalAt(refunds: readonly Refund[], at: number): number {
  return refunds
    .filter((r) => (r.steps[0]?.at ?? Infinity) <= at)
    .filter((r) => {
      const known = r.steps.filter((step) => step.at <= at).at(-1);
      return known !== undefined && !isVoid(known.status);
    })
    .reduce((total, r) => total + r.amount, 0);
}

function eventsOf(s: Story): unknown[] {
  const events: unknown[] = [];
  let n = 0;
  const id = () => `evt_${String((n += 1))}`;
  for (const r of s.refunds) {
    for (const step of r.steps) {
      events.push(
        refundEvent({
          refundId: r.id,
          paymentIntent: 'pi_cs_1',
          eventId: id(),
          amount: r.amount,
          type: step.type,
          status: step.status,
          created: step.at,
        }),
      );
    }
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

/** Small enough to try every arrival order: at most six events, so at most 720 orders. */
const smallStory = story.filter((s) => eventsOf(s).length <= 6);

/**
 * Measured at about a second on the author's machine and several times that
 * under load; hosted CI is slower again. A property test must fail on a wrong
 * answer, never on the clock, so this is far above any run it will see.
 */
const SLOW_TEST_BUDGET_MS = 120_000;

const referenceRefunded = (s: Story): number =>
  Math.min(
    PAID,
    s.refunds
      .filter((r) => !isVoid(finalStatus(r)))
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

  it.each([
    [
      'a bank refund that succeeded and then failed',
      'succeeded',
      'failed',
      'paid',
      0,
    ],
    [
      'a refund that failed and then took a status Stripe added later',
      'failed',
      'mystery',
      'refunded',
      6500,
    ],
  ] as const)(
    'reads %s in one second the way its last word says, in every order',
    (_name, first, second, state, refunded) => {
      const events = [
        refundEvent({
          eventId: 'evt_e1',
          refundId: 're_x',
          paymentIntent: 'pi_cs_1',
          type: 'refund.created',
          status: 'pending',
          created: 1000,
        }),
        refundEvent({
          eventId: 'evt_e2',
          refundId: 're_x',
          paymentIntent: 'pi_cs_1',
          type: 'refund.updated',
          status: first,
          created: 1001,
        }),
        refundEvent({
          eventId: 'evt_e3',
          refundId: 're_x',
          paymentIntent: 'pi_cs_1',
          type: 'refund.updated',
          status: second,
          created: 1001,
        }),
      ];
      for (const arrival of permutations(events.map((_, i) => i))) {
        expect(readBack(stored(events, arrival))).toEqual({ state, refunded });
      }
    },
  );

  it('reads the larger of two charge totals reported in the same second, in every order', () => {
    const events = [500, 2000, 1000].map((amountRefunded, i) =>
      chargeRefundedEvent({
        eventId: `evt_f${String(i)}`,
        chargeId: 'ch_1',
        paymentIntent: 'pi_cs_1',
        amountRefunded,
        created: 1000,
      }),
    );
    for (const arrival of permutations(events.map((_, i) => i))) {
      expect(readBack(stored(events, arrival))).toEqual({
        state: 'part_refunded',
        refunded: 2000,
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
    { numRuns: 800 },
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

  test.prop([smallStory], { numRuns: 300 })(
    'every permutation of a small story ends the same',
    (s) => {
      const events = eventsOf(s);
      const expected = referenceRefunded(s);
      for (const arrival of permutations(events.map((_, i) => i))) {
        expect(readBack(stored(events, arrival))).toEqual({
          state: stateOf(expected),
          refunded: expected,
        });
      }
    },
    SLOW_TEST_BUDGET_MS,
  );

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
