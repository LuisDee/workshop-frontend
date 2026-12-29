import { fc, test } from '@fast-check/vitest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { compareRows } from '../../src/record/derive';
import type { Ledger } from '../../src/record/ledger';
import { isMoneyRow, type Row } from '../../src/record/row';
import {
  NOW_S,
  attendeesIn as attendees,
  viewIn,
  blockNetwork,
  chargeRefundedEvent,
  d1Ledger,
  disputeEvent,
  openDatabase,
  refundEvent,
  rowOf,
  sessionEvent,
  type TestDatabase,
} from './support/record';

describe('who is coming, read from the rows', () => {
  const pay = rowOf(sessionEvent({ sessionId: 'cs_1' }));

  it('counts a payment with no refund as paid', () => {
    expect(attendees([pay])).toMatchObject([
      { sessionId: 'cs_1', state: 'paid', refundedAmount: 0 },
    ]);
  });

  it('shows a refund made at the charge level as refunded, with no refund object seen', () => {
    const rows = [
      pay,
      rowOf(
        chargeRefundedEvent({ paymentIntent: 'pi_cs_1', amountRefunded: 6500 }),
      ),
    ];
    expect(attendees(rows)).toMatchObject([{ state: 'refunded' }]);
  });

  it('shows part_refunded for a charge-level partial refund', () => {
    const rows = [
      pay,
      rowOf(
        chargeRefundedEvent({ paymentIntent: 'pi_cs_1', amountRefunded: 1000 }),
      ),
    ];
    expect(attendees(rows)).toMatchObject([
      { state: 'part_refunded', refundedAmount: 1000 },
    ]);
  });

  it('shows paid again when a refund fails after the charge-level event named it refunded', () => {
    const rows = [
      pay,
      rowOf(
        refundEvent({
          refundId: 're_f',
          paymentIntent: 'pi_cs_1',
          amount: 6500,
        }),
      ),
      rowOf(
        chargeRefundedEvent({ paymentIntent: 'pi_cs_1', amountRefunded: 6500 }),
      ),
      rowOf(
        refundEvent({
          refundId: 're_f',
          paymentIntent: 'pi_cs_1',
          amount: 6500,
          type: 'refund.failed',
          status: 'failed',
          created: NOW_S - 1,
        }),
      ),
    ];
    expect(attendees(rows)).toMatchObject([
      { state: 'paid', refundedAmount: 0 },
    ]);
  });

  it('reads the sum of the refund objects, not a charge-level total, once a refund object is known', () => {
    const rows = [
      pay,
      rowOf(
        refundEvent({
          refundId: 're_1',
          paymentIntent: 'pi_cs_1',
          amount: 1000,
          created: NOW_S - 6,
        }),
      ),
      rowOf(
        chargeRefundedEvent({
          paymentIntent: 'pi_cs_1',
          amountRefunded: 3000,
          created: NOW_S - 4,
        }),
      ),
    ];
    expect(attendees(rows)).toMatchObject([
      { state: 'part_refunded', refundedAmount: 1000 },
    ]);
  });

  it('reads the newest charge-level total, not the largest, when no refund object is known', () => {
    const rows = [
      pay,
      rowOf(
        chargeRefundedEvent({
          paymentIntent: 'pi_cs_1',
          amountRefunded: 6500,
          created: NOW_S - 6,
        }),
      ),
      rowOf(
        chargeRefundedEvent({
          paymentIntent: 'pi_cs_1',
          amountRefunded: 1000,
          created: NOW_S - 4,
        }),
      ),
    ];
    expect(attendees(rows)).toMatchObject([
      { state: 'part_refunded', refundedAmount: 1000 },
    ]);
  });

  it('reads a refund that went requires_action then canceled in one second as not refunded', () => {
    const rows = [
      pay,
      rowOf(
        refundEvent({
          refundId: 're_c',
          paymentIntent: 'pi_cs_1',
          amount: 6500,
          status: 'pending',
          created: NOW_S - 3,
        }),
      ),
      rowOf(
        refundEvent({
          refundId: 're_c',
          paymentIntent: 'pi_cs_1',
          amount: 6500,
          type: 'refund.updated',
          status: 'requires_action',
          created: NOW_S - 2,
        }),
      ),
      rowOf(
        refundEvent({
          refundId: 're_c',
          paymentIntent: 'pi_cs_1',
          amount: 6500,
          type: 'refund.updated',
          status: 'canceled',
          created: NOW_S - 2,
        }),
      ),
    ];
    for (const order of [rows, [...rows].reverse()]) {
      expect(attendees(order)).toMatchObject([
        { state: 'paid', refundedAmount: 0 },
      ]);
    }
  });

  it('does not report more refunded than was paid', () => {
    const rows = [
      pay,
      rowOf(refundEvent({ paymentIntent: 'pi_cs_1', amount: 99_999 })),
    ];
    expect(attendees(rows)[0]?.refundedAmount).toBe(6500);
  });

  it('does not count a canceled refund', () => {
    const rows = [
      pay,
      rowOf(
        refundEvent({
          paymentIntent: 'pi_cs_1',
          status: 'canceled',
          type: 'refund.updated',
        }),
      ),
    ];
    expect(attendees(rows)).toMatchObject([{ state: 'paid' }]);
  });

  it('keeps a payment as paid when a dispute for it was won', () => {
    const rows = [
      pay,
      rowOf(
        disputeEvent({
          disputeId: 'dp_1',
          paymentIntent: 'pi_cs_1',
          status: 'won',
          type: 'charge.dispute.closed',
        }),
      ),
    ];
    expect(attendees(rows)).toMatchObject([{ state: 'paid' }]);
  });

  it('shows a dispute that is lost as disputed', () => {
    const rows = [
      pay,
      rowOf(
        disputeEvent({
          disputeId: 'dp_1',
          paymentIntent: 'pi_cs_1',
          status: 'lost',
          type: 'charge.dispute.closed',
        }),
      ),
    ];
    expect(attendees(rows)).toMatchObject([{ state: 'disputed' }]);
  });

  it('shows a dispute that was prevented as paid, not disputed', () => {
    const rows = [
      pay,
      rowOf(
        disputeEvent({
          disputeId: 'dp_2',
          paymentIntent: 'pi_cs_1',
          status: 'prevented',
          type: 'charge.dispute.closed',
        }),
      ),
    ];
    expect(attendees(rows)).toMatchObject([{ state: 'paid' }]);
  });

  it('shows a payment that failed and was never paid as failed', () => {
    const rows = [
      rowOf(
        sessionEvent({
          sessionId: 'cs_2',
          type: 'checkout.session.async_payment_failed',
          paymentStatus: 'unpaid',
        }),
      ),
    ];
    expect(attendees(rows)).toMatchObject([{ state: 'failed' }]);
  });

  it('shows a session as paid when a failure arrived for it and a payment too', () => {
    const rows = [
      rowOf(
        sessionEvent({
          sessionId: 'cs_2',
          type: 'checkout.session.async_payment_failed',
          paymentStatus: 'unpaid',
        }),
      ),
      rowOf(sessionEvent({ sessionId: 'cs_2' })),
    ];
    expect(attendees(rows)).toMatchObject([
      { sessionId: 'cs_2', state: 'paid' },
    ]);
  });

  it.each([
    ['completed, then async_payment_succeeded', false],
    ['async_payment_succeeded stored first', true],
  ])(
    'shows the buyer of the earliest payment row when two rows name one session (%s)',
    (_name, reversed) => {
      const first = rowOf(
        sessionEvent({
          sessionId: 'cs_two',
          email: 'first@example.test',
          created: NOW_S - 30,
        }),
      );
      const second = rowOf(
        sessionEvent({
          sessionId: 'cs_two',
          type: 'checkout.session.async_payment_succeeded',
          email: 'second@example.test',
          created: NOW_S - 20,
        }),
      );
      const rows = reversed ? [second, first] : [first, second];
      expect(attendees(rows)).toMatchObject([
        { sessionId: 'cs_two', email: 'first@example.test' },
      ]);
    },
  );

  it('lists nobody for an empty record', () => {
    expect(attendees([])).toEqual([]);
  });
});

describe('how refunds and disputes find their payment', () => {
  const refundOf = (options: Parameters<typeof refundEvent>[0]) =>
    rowOf(refundEvent(options));

  it('keeps refunds that name only a charge out of the list, as unmatched money', () => {
    const rows = [
      refundOf({ refundId: 're_1', charge: 'ch_1', amount: 1000 }),
      refundOf({ refundId: 're_2', charge: 'ch_1', amount: 500 }),
    ];
    expect(viewIn(rows)).toEqual({
      attendees: [],
      testBookings: [],
      unmatched: [
        {
          kind: 'refund',
          objectId: 're_1',
          paymentIntent: null,
          chargeId: 'ch_1',
          amount: 1000,
          status: 'succeeded',
        },
        {
          kind: 'refund',
          objectId: 're_2',
          paymentIntent: null,
          chargeId: 'ch_1',
          amount: 500,
          status: 'succeeded',
        },
      ],
    });
  });

  it('keeps refunds that name nothing but themselves apart', () => {
    const rows = [
      refundOf({ refundId: 're_1', amount: 1000 }),
      refundOf({ refundId: 're_2', amount: 500 }),
    ];
    expect(viewIn(rows).unmatched.map((u) => u.amount)).toEqual([1000, 500]);
  });

  it('lists one refund once when an early copy named no charge and a later copy named it', () => {
    const rows = [
      refundOf({ refundId: 're_1', amount: 1000, created: NOW_S - 20 }),
      refundOf({
        refundId: 're_1',
        charge: 'ch_1',
        amount: 1000,
        status: 'pending',
        type: 'refund.updated',
        created: NOW_S - 10,
      }),
    ];
    expect(viewIn(rows).unmatched).toEqual([
      {
        kind: 'refund',
        objectId: 're_1',
        paymentIntent: null,
        chargeId: 'ch_1',
        amount: 1000,
        status: 'pending',
      },
    ]);
  });

  it('finds the payment for a refund that names a charge, through a dispute that names both', () => {
    const rows = [
      rowOf(sessionEvent({ sessionId: 'cs_1' })),
      rowOf(
        disputeEvent({
          disputeId: 'dp_1',
          paymentIntent: 'pi_cs_1',
          charge: 'ch_1',
          status: 'won',
        }),
      ),
      refundOf({ refundId: 're_1', charge: 'ch_1', amount: 6500 }),
    ];
    expect(attendees(rows)).toMatchObject([
      { sessionId: 'cs_1', state: 'refunded' },
    ]);
  });

  it('uses the earliest payment intent when two name the same charge', () => {
    const rows = [
      rowOf(sessionEvent({ sessionId: 'cs_a' })),
      rowOf(sessionEvent({ sessionId: 'cs_b' })),
      rowOf(
        chargeRefundedEvent({
          chargeId: 'ch_1',
          paymentIntent: 'pi_cs_b',
          created: NOW_S - 1,
          amountRefunded: 100,
        }),
      ),
      rowOf(
        disputeEvent({
          disputeId: 'dp_1',
          paymentIntent: 'pi_cs_a',
          charge: 'ch_1',
          status: 'won',
          created: NOW_S - 9,
        }),
      ),
      refundOf({ refundId: 're_1', charge: 'ch_1', amount: 6500 }),
    ];
    expect(attendees(rows).map((a) => `${a.sessionId} ${a.state}`)).toEqual([
      'cs_a refunded',
      'cs_b part_refunded',
    ]);
  });

  it('lists a payment with no payment intent once, with nothing joined to it', () => {
    const rows = [
      rowOf(sessionEvent({ sessionId: 'cs_1', paymentIntent: null })),
    ];
    expect(attendees(rows)).toMatchObject([
      { sessionId: 'cs_1', state: 'paid' },
    ]);
  });

  it('lists payments by session id and puts refunds with no payment in unmatched, never in the list', () => {
    const rows = [
      refundOf({ refundId: 're_z', paymentIntent: 'pi_orphan' }),
      rowOf(sessionEvent({ sessionId: 'cs_b' })),
      refundOf({ refundId: 're_a', paymentIntent: 'pi_aaa' }),
      rowOf(sessionEvent({ sessionId: 'cs_a' })),
    ];
    const view = viewIn(rows);
    expect(view.attendees.map((a) => a.sessionId)).toEqual(['cs_a', 'cs_b']);
    expect(view.unmatched.map((u) => u.objectId)).toEqual(['re_a', 're_z']);
  });

  it('ties a refund that arrived before its payment to it once the payment arrives', () => {
    const early = refundOf({ refundId: 're_1', paymentIntent: 'pi_cs_1' });
    const payment = rowOf(sessionEvent({ sessionId: 'cs_1' }));
    expect(viewIn([early]).unmatched).toHaveLength(1);
    expect(viewIn([early, payment])).toMatchObject({
      attendees: [{ sessionId: 'cs_1', state: 'refunded' }],
      unmatched: [],
    });
    expect(viewIn([payment, early])).toEqual(viewIn([early, payment]));
  });

  it('puts a dispute with no payment in unmatched with its status', () => {
    const rows = [
      rowOf(
        disputeEvent({
          disputeId: 'dp_9',
          paymentIntent: 'pi_dash',
          status: 'needs_response',
        }),
      ),
    ];
    expect(viewIn(rows)).toEqual({
      attendees: [],
      testBookings: [],
      unmatched: [
        {
          kind: 'dispute',
          objectId: 'dp_9',
          paymentIntent: 'pi_dash',
          chargeId: null,
          amount: 6500,
          status: 'needs_response',
        },
      ],
    });
  });

  it('keeps a payment as paid when its dispute was closed as warning_closed', () => {
    const rows = [
      rowOf(sessionEvent({ sessionId: 'cs_1' })),
      rowOf(
        disputeEvent({
          disputeId: 'dp_1',
          paymentIntent: 'pi_cs_1',
          status: 'warning_closed',
          type: 'charge.dispute.closed',
        }),
      ),
    ];
    expect(attendees(rows)).toMatchObject([{ state: 'paid' }]);
  });

  it('treats two statuses of one refund in the same second the same in either order', () => {
    const pending = refundOf({
      refundId: 're_1',
      paymentIntent: 'pi_cs_1',
      status: 'pending',
      type: 'refund.updated',
      created: NOW_S - 5,
    });
    const done = refundOf({
      refundId: 're_1',
      paymentIntent: 'pi_cs_1',
      status: 'succeeded',
      type: 'refund.updated',
      created: NOW_S - 5,
    });
    const pay = rowOf(sessionEvent({ sessionId: 'cs_1' }));
    expect([
      attendees([pay, pending, done]),
      attendees([done, pending, pay]),
    ]).toEqual([
      attendees([pay, done, pending]),
      attendees([pending, done, pay]),
    ]);
    expect(attendees([pay, pending, done])).toMatchObject([
      { state: 'refunded' },
    ]);
  });

  it('orders rows from the same second and type by event id when nothing else differs', () => {
    const a = refundOf({
      eventId: 'evt_a',
      refundId: 're_1',
      paymentIntent: 'pi_cs_1',
      status: 'succeeded',
      type: 'refund.updated',
      created: NOW_S - 5,
    });
    expect(compareRows(a, { ...a, eventId: 'evt_b' })).toBeLessThan(0);
    expect(compareRows({ ...a, eventId: 'evt_b' }, a)).toBeGreaterThan(0);
    expect(compareRows(a, { ...a })).toBe(0);
  });

  it('orders rows by time, then event type, then status', () => {
    const base = refundOf({ refundId: 're_1', status: 'pending', created: 10 });
    expect(compareRows(base, { ...base, eventCreated: 11 })).toBeLessThan(0);
    expect(
      compareRows(base, { ...base, eventType: 'refund.updated' }),
    ).toBeLessThan(0);
    expect(compareRows(base, { ...base, status: 'succeeded' })).toBeLessThan(0);
    expect(compareRows({ ...base, status: 'succeeded' }, base)).toBeGreaterThan(
      0,
    );
  });
});

interface Fact {
  readonly make: (eventId: string, twinOf?: string) => unknown;
}

const created = fc.integer({ min: 1000, max: 1004 });
const slot = fc.integer({ min: 0, max: 2 });

const sessionFact = fc
  .tuple(
    slot,
    created,
    fc.constantFrom(
      'checkout.session.completed',
      'checkout.session.async_payment_succeeded',
      'checkout.session.async_payment_failed',
    ),
  )
  .map(([n, at, type]): Fact => ({
    make: (eventId) =>
      sessionEvent({
        eventId,
        type,
        sessionId: `cs_${String(n)}`,
        paymentIntent: `pi_${String(n)}`,
        paymentStatus:
          type === 'checkout.session.async_payment_failed' ? 'unpaid' : 'paid',
        created: at,
      }),
  }));

const refundFact = fc
  .tuple(
    slot,
    slot,
    created,
    fc.constantFrom('refund.created', 'refund.updated', 'refund.failed'),
    fc.constantFrom('pending', 'succeeded', 'failed', 'canceled'),
    fc.constantFrom(500, 2000, 6500),
    fc.boolean(),
  )
  .map(([n, which, at, type, status, amount, byCharge]): Fact => ({
    make: (eventId) =>
      refundEvent({
        eventId,
        type,
        status,
        amount,
        refundId: `re_${String(which)}_${String(n)}`,
        paymentIntent: byCharge ? null : `pi_${String(n)}`,
        charge: byCharge ? `ch_${String(n)}` : null,
        created: at,
      }),
  }));

const chargeFact = fc
  .tuple(slot, created, fc.constantFrom(500, 6500))
  .map(([n, at, amountRefunded]): Fact => ({
    make: (eventId) =>
      chargeRefundedEvent({
        eventId,
        chargeId: `ch_${String(n)}`,
        paymentIntent: `pi_${String(n)}`,
        amountRefunded,
        created: at,
      }),
  }));

const disputeFact = fc
  .tuple(
    slot,
    created,
    fc.constantFrom(
      'charge.dispute.created',
      'charge.dispute.updated',
      'charge.dispute.closed',
      'charge.dispute.funds_withdrawn',
      'charge.dispute.funds_reinstated',
    ),
    fc.constantFrom('needs_response', 'under_review', 'won', 'lost'),
    fc.boolean(),
  )
  .map(([n, at, type, status, byCharge]): Fact => ({
    make: (eventId) =>
      disputeEvent({
        eventId,
        type,
        status,
        disputeId: `dp_${String(n)}`,
        paymentIntent: byCharge ? null : `pi_${String(n)}`,
        charge: byCharge ? `ch_${String(n)}` : null,
        created: at,
      }),
  }));

const factList = fc.array(
  fc.oneof(sessionFact, sessionFact, refundFact, chargeFact, disputeFact),
  { minLength: 1, maxLength: 14 },
);

function distinctEvents(generated: readonly Fact[]): unknown[] {
  const seen = new Set<string>();
  const events: unknown[] = [];
  generated.forEach((fact, i) => {
    const event = fact.make(`evt_${String(i)}`);
    const row = rowOf(event as Parameters<typeof rowOf>[0]);
    const key = `${row.objectKey}|${row.eventType}`;
    if (seen.has(key)) return;
    seen.add(key);
    events.push(event);
  });
  return events;
}

function twinsOf(events: readonly unknown[], picks: readonly number[]) {
  if (events.length === 0) return [];
  return picks.map((n, i) => ({
    ...(events[n % events.length] as object),
    id: `evt_twin_${String(i)}`,
  }));
}

const scenario = factList.chain((generated) =>
  fc.record({
    generated: fc.constant(generated),
    order: fc.shuffledSubarray(
      generated.map((_, i) => i),
      { minLength: generated.length, maxLength: generated.length },
    ),
    repeats: fc.array(fc.nat({ max: generated.length - 1 }), { maxLength: 20 }),
  }),
);

async function deliver(
  ledger: Ledger,
  events: readonly unknown[],
  order: readonly number[],
): Promise<Row[]> {
  for (const index of order) {
    const event = events[index];
    if (event !== undefined) {
      await ledger.append(rowOf(event as Parameters<typeof rowOf>[0]));
    }
  }
  return (await ledger.all()).filter(isMoneyRow);
}

const forget = (rows: readonly Row[]) =>
  rows
    .map((row) => ({ ...row, storedAt: 0 }))
    .sort((a, b) => (a.eventId < b.eventId ? -1 : 1));

const keysOf = (rows: readonly Row[]) =>
  rows.map((r) => `${r.objectKey}|${r.eventType}`).sort();

function memoryLedger(): Ledger {
  const rows: Row[] = [];
  return {
    append: (row: Row) => {
      const seen = rows.some(
        (r) =>
          r.eventId === row.eventId ||
          (r.objectKey === row.objectKey && r.eventType === row.eventType),
      );
      if (seen) return Promise.resolve('duplicate' as const);
      rows.push(row);
      return Promise.resolve('inserted' as const);
    },
    all: () => Promise.resolve([...rows]),
  };
}

describe('any order and any repetition of the same events gives the same record', () => {
  test.prop([scenario], { numRuns: 200 })(
    'the same rows and the same attendees',
    async ({ generated, order, repeats }) => {
      const events = distinctEvents(generated);
      const everything = events.map((_, i) => i);
      const arrival = [
        ...order.filter((i) => i < events.length),
        ...repeats.map((n) => n % Math.max(events.length, 1)),
      ];
      const base = await deliver(memoryLedger(), events, everything);
      const other = await deliver(memoryLedger(), events, arrival);
      expect(forget(other)).toEqual(forget(base));
      expect(attendees(other)).toEqual(attendees(base));
    },
  );

  test.prop([scenario], { numRuns: 200 })(
    'a twin event with a new id changes nothing a visitor can see',
    async ({ generated, repeats }) => {
      const events = distinctEvents(generated);
      const twins = twinsOf(events, repeats);
      const base = await deliver(
        memoryLedger(),
        events,
        events.map((_, i) => i),
      );
      const withTwins = [...twins, ...events];
      const other = await deliver(
        memoryLedger(),
        withTwins,
        withTwins.map((_, i) => i),
      );
      expect(keysOf(other)).toEqual(keysOf(base));
      expect(attendees(other)).toEqual(attendees(base));
    },
  );
});

describe('the same property holds against the real database', () => {
  let database: TestDatabase;
  beforeAll(async () => {
    blockNetwork();
    database = await openDatabase();
  }, 60_000);
  afterAll(async () => {
    await database.dispose();
  });

  test.prop([scenario], { numRuns: 15 })(
    'reversed delivery with every event sent twice ends in the same record',
    async ({ generated }) => {
      const events = distinctEvents(generated);
      const forward = events.map((_, i) => i);
      const backward = [...forward].reverse().flatMap((i) => [i, i]);
      await database.reset();
      const base = await deliver(d1Ledger(database), events, forward);
      await database.reset();
      const other = await deliver(d1Ledger(database), events, backward);
      expect(forget(other)).toEqual(forget(base));
      expect(attendees(other)).toEqual(attendees(base));
    },
    120_000,
  );
});
