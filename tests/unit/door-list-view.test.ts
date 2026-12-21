import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildDoorList } from '../../src/admin/door-list';
import { selectLedgerRows } from '../../src/record/d1-ledger';
import { WORKSHOP, paidRows, rowsFor } from './support/access';
import { readerOver, run } from './support/attendees';
import {
  blockNetwork,
  chargeRefundedEvent,
  d1Ledger,
  disputeEvent,
  harness,
  openDatabase,
  refundEvent,
  sessionEvent,
  type TestDatabase,
} from './support/record';

const FAILED = 'checkout.session.async_payment_failed';

const events = () => [
  sessionEvent({ sessionId: 'cs_01', name: 'Ana Early', amount: 5000 }),
  sessionEvent({
    sessionId: 'cs_02',
    name: 'Bo Standard',
    amount: 6500,
    instagram: null,
  }),
  sessionEvent({ sessionId: 'cs_03', name: 'Cy Refunded', amount: 6500 }),
  refundEvent({ paymentIntent: 'pi_cs_03', amount: 6500 }),
  sessionEvent({ sessionId: 'cs_04', name: 'Di Part', amount: 6500 }),
  chargeRefundedEvent({ paymentIntent: 'pi_cs_04', amountRefunded: 2000 }),
  sessionEvent({ sessionId: 'cs_05', name: 'Ed Disputed', amount: 6500 }),
  disputeEvent({ paymentIntent: 'pi_cs_05' }),
  sessionEvent({
    sessionId: 'cs_06',
    name: 'Flo Failed',
    type: FAILED,
    paymentStatus: 'unpaid',
  }),
  sessionEvent({ sessionId: 'cs_07', name: 'Gus Odd', amount: 4000 }),
  sessionEvent({
    sessionId: 'cs_08',
    name: 'Hal Lesson',
    workshop: 'a-private-lesson',
    paymentLink: null,
  }),
];

describe('the door list and npm run attendees give one list', () => {
  let database: TestDatabase;
  beforeAll(async () => {
    blockNetwork();
    database = await openDatabase();
  }, 60_000);
  afterAll(async () => {
    await database.dispose();
  });
  beforeEach(async () => {
    await database.reset();
  });

  it('shows the same people, amounts, states and order, without failed payments', async () => {
    const h = harness(d1Ledger(database));
    for (const event of events()) {
      expect((await h.deliver(event)).status).toBe(200);
    }
    const list = buildDoorList(await selectLedgerRows(database.db), WORKSHOP);
    const command = await run([], {
      reader: readerOver(database),
      workshops: [{ slug: 'test-workshop', label: WORKSHOP.label }],
    });
    expect(command.code).toBe(0);

    const commandLines = command.out
      .split('\n')
      .filter((line) =>
        /^\S.*\s(paid|refunded|part_refunded|disputed|failed)\s/.test(line),
      )
      .filter((line) => !line.startsWith('Workshop:'));
    const expected = list.bookings.map((booking) => ({
      name: booking.name,
      amount: booking.amountPaid,
      state: booking.state.replace(' ', '_'),
    }));
    const fromCommand = commandLines
      .map((line) => ({
        name: expected.find((e) => line.startsWith(e.name))?.name,
        line,
      }))
      .filter((entry) => entry.name !== undefined);
    expect(fromCommand.map((entry) => entry.name)).toEqual(
      expected.map((e) => e.name),
    );
    for (const [index, entry] of fromCommand.entries()) {
      expect(entry.line).toContain(expected[index]?.amount);
      expect(entry.line).toMatch(
        new RegExp(`\\s${expected[index]?.state ?? ''}\\s`),
      );
    }
    expect(command.out).toContain('Flo Failed');
    expect(list.bookings.map((b) => b.name)).not.toContain('Flo Failed');
    expect(list.bookings.map((b) => b.name)).not.toContain('Hal Lesson');
    expect(command.out).toContain(`Places: ${String(list.taken)}`);
  });

  it('reads only what the migration stored, with one SELECT', async () => {
    const statements: string[] = [];
    const spy = {
      prepare: (sql: string) => {
        statements.push(sql);
        return database.db.prepare(sql);
      },
    };
    await selectLedgerRows(spy);
    expect(statements).toHaveLength(1);
    expect(statements[0]).toMatch(/^\s*SELECT\b/);
  });
});

describe('the door list view', () => {
  const list = buildDoorList(rowsFor(...events()), WORKSHOP);
  const byName = (name: string) => {
    const found = list.bookings.find((booking) => booking.name === name);
    if (found === undefined) throw new Error(`no booking for ${name}`);
    return found;
  };

  it('names each ticket from the content prices', () => {
    expect(byName('Ana Early').ticket).toBe('Early bird');
    expect(byName('Bo Standard').ticket).toBe('Standard');
    expect(byName('Gus Odd').ticket).toBe('Other');
  });

  it('shows the state in plain words', () => {
    expect(byName('Cy Refunded').state).toBe('refunded');
    expect(byName('Di Part').state).toBe('part refunded');
    expect(byName('Ed Disputed').state).toBe('disputed');
    expect(byName('Ana Early').state).toBe('paid');
  });

  it('counts places taken against the capacity from the content file', () => {
    expect(list.capacity).toBe(WORKSHOP.capacity);
    expect(list.taken).toBe(5);
  });

  it('shows the time paid in the workshop zone', () => {
    const rows = rowsFor(
      sessionEvent({
        sessionId: 'cs_t',
        created: Date.UTC(2026, 11, 20, 3, 5) / 1000,
      }),
    );
    expect(buildDoorList(rows, WORKSHOP).bookings[0]?.paidAt).toBe(
      'Dec 19, 2026, 7:05 PM PST',
    );
  });

  it('keeps an Instagram handle or null, and formats the amount', () => {
    expect(byName('Bo Standard').instagram).toBeNull();
    expect(byName('Ana Early').instagram).toBe('@ana.dances');
    expect(byName('Ana Early').amountPaid).toBe('$50.00');
  });

  it('shows the email Stripe collected and nothing else about the buyer', () => {
    const { bookings } = buildDoorList(paidRows(), WORKSHOP);
    expect(bookings.map((b) => b.email)).toEqual([
      'ana.buyer@example.com',
      'bo.buyer@example.com',
    ]);
    for (const booking of bookings) {
      expect(Object.keys(booking).sort()).toEqual([
        'amountPaid',
        'email',
        'instagram',
        'name',
        'paidAt',
        'state',
        'ticket',
      ]);
    }
    expect(JSON.stringify(bookings)).not.toMatch(/cs_|pi_|ch_|cus_/);
  });

  it('gives no email for a booking Stripe collected none for', () => {
    const rows = rowsFor(
      sessionEvent({ sessionId: 'cs_n', name: 'No Mail', email: null }),
    );
    expect(buildDoorList(rows, WORKSHOP).bookings[0]?.email).toBeNull();
  });

  it('has an empty list and no places taken when nobody has paid', () => {
    expect(buildDoorList([], WORKSHOP)).toEqual({
      taken: 0,
      capacity: WORKSHOP.capacity,
      bookings: [],
    });
  });
});
