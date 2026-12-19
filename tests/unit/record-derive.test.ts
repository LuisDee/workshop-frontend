import { fc, test } from '@fast-check/vitest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { attendees } from '../../src/record/derive';
import type { Ledger } from '../../src/record/ledger';
import type { Row } from '../../src/record/row';
import {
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

  it('lists nobody for an empty record', () => {
    expect(attendees([])).toEqual([]);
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

/** Facts turned into events, keeping the first of any two that name the same object and type, so every event is distinct. */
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

/** Delivers `order` (indexes into the events, repeats allowed) and returns what the ledger holds. */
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
  return ledger.all();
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
    append: (row) => {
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
      const twins = repeats.map((n, i) =>
        generated[n % generated.length]?.make(`evt_twin_${String(i)}`),
      );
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
