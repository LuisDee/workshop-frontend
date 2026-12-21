import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { buildDoorList } from '../../src/admin/door-list';
import { drainDue } from '../../src/email/drain';
import {
  renderConfirmation,
  renderOrganiserNotice,
} from '../../src/email/render';
import { classify, type StripeEventLike } from '../../src/record/classify';
import { selectLedgerRows } from '../../src/record/d1-ledger';
import {
  bookingNumber,
  isTestBooking,
  ledgerView,
} from '../../src/record/derive';
import { recordEvent } from '../../src/record/ingest';
import { runReconcile } from '../../src/record/reconcile';
import type { PaymentRow, Row } from '../../src/record/row';
import { WORKSHOP as DOOR_WORKSHOP } from './support/access';
import {
  ORGANISERS,
  SITE,
  WORKSHOP,
  bookingEvent,
  d1Stack,
  type Stack,
} from './support/email';
import {
  NOW_MS,
  NOW_S,
  SCOPE,
  blockNetwork,
  chargeRefundedEvent,
  d1Ledger,
  d1RunLog,
  harness,
  openDatabase,
  refundEvent,
  rowOf,
  sessionEvent,
  viewIn,
  type TestDatabase,
} from './support/record';
import { StrictStripe, emptyWorld, stripeHas } from './support/stripe-reader';

vi.setConfig({ testTimeout: 30_000 });

const TEST_LINK = 'plink_test';
const T = NOW_S - 1000;

/** A completed session with a total of zero. */
const freeSession = (
  options: { sessionId?: string; created?: number; workshop?: string } = {},
) =>
  sessionEvent({
    ...options,
    paymentIntent: null,
    amount: 0,
    testBooking: true,
    paymentLink: TEST_LINK,
    workshop: options.workshop ?? SCOPE.workshop,
  });

const scope = { ...SCOPE, linkIds: [...SCOPE.linkIds, TEST_LINK] };

describe('the classifier on a real-shaped no-cost session event', () => {
  it('records a payment row with status paid and amount 0', () => {
    const event = freeSession({
      sessionId: 'cs_free',
      workshop: WORKSHOP.stripeLookupKey,
    });
    const object = event.data.object;
    expect(object.payment_intent).toBeNull();
    expect(object.amount_total).toBe(0);
    expect(object.payment_status).toBe('paid');
    expect(classify(event as unknown as StripeEventLike, NOW_MS)).toMatchObject(
      {
        action: 'record',
        row: {
          kind: 'payment',
          status: 'paid',
          amount: 0,
          paymentIntent: null,
          sessionId: 'cs_free',
        },
      },
    );
  });
});

describe('who is coming, with paid, refunded and test rows together', () => {
  const rows: Row[] = [
    rowOf(sessionEvent({ sessionId: 'cs_paid', created: T })),
    rowOf(sessionEvent({ sessionId: 'cs_refunded', created: T })),
    rowOf(
      refundEvent({
        paymentIntent: 'pi_cs_refunded',
        amount: 6500,
        created: T + 5,
      }),
    ),
    rowOf(freeSession({ sessionId: 'cs_free_1', created: T })),
    rowOf(freeSession({ sessionId: 'cs_free_2', created: T + 1 })),
  ];
  const view = () => viewIn(rows);

  it('counts the paid and the refunded buyer and never a test booking', () => {
    expect(view().attendees.map((a) => [a.sessionId, a.state])).toEqual([
      ['cs_paid', 'paid'],
      ['cs_refunded', 'refunded'],
    ]);
  });

  it('lists the test bookings on their own', () => {
    expect(view().testBookings).toMatchObject([
      {
        sessionId: 'cs_free_1',
        name: 'Ana Dancer',
        email: 'ana@example.test',
        instagram: '@ana.dances',
        link: TEST_LINK,
        currency: 'usd',
      },
      { sessionId: 'cs_free_2' },
    ]);
  });

  it('leaves a test booking out of the unmatched list', () => {
    expect(view().unmatched).toEqual([]);
  });

  it('gives the same view whatever order the rows arrive in', () => {
    expect(viewIn([...rows].reverse())).toEqual(view());
  });

  it('counts a booking paid in full through the test link as an ordinary attendee', () => {
    const paid = sessionEvent({
      sessionId: 'cs_paid_on_test_link',
      paymentLink: TEST_LINK,
    });
    const result = viewIn([rowOf(paid)]);
    expect(result.attendees).toMatchObject([
      { sessionId: 'cs_paid_on_test_link', state: 'paid', paidAmount: 6500 },
    ]);
    expect(result.testBookings).toEqual([]);
  });

  it('knows a test booking from the row alone', () => {
    expect(rows.filter(isTestBooking).map((row) => row.eventId)).toHaveLength(
      2,
    );
    expect(rows.filter((row) => !isTestBooking(row))).toHaveLength(3);
  });

  it('is not fooled by a refund snapshot with no payment', () => {
    const result = viewIn([
      rowOf(chargeRefundedEvent({ chargeId: 'ch_x', amountRefunded: 0 })),
    ]);
    expect(result.testBookings).toEqual([]);
  });
});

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

const reconcile = (world = emptyWorld()) =>
  runReconcile({
    reader: new StrictStripe(world),
    ledger: d1Ledger(database),
    runLog: d1RunLog(database),
    scope,
    observedAt: NOW_S,
  });

describe('the scheduled reconciliation and a test booking', () => {
  it('heals a missed test booking the way it heals a missed paid one', async () => {
    const world = emptyWorld();
    const has = stripeHas(world);
    has.payment({ sessionId: 'cs_paid', created: T });
    const free = freeSession({ sessionId: 'cs_free', created: T });
    world.sessions.push({
      ...free.data.object,
      created: T,
      status: 'complete',
    });

    const first = await reconcile(world);
    expect(first).toMatchObject({ inserted: 2, unhealed: 0, complete: true });
    const view = viewIn(await d1Ledger(database).all());
    expect(view.attendees.map((a) => a.sessionId)).toEqual(['cs_paid']);
    expect(view.testBookings.map((b) => b.sessionId)).toEqual(['cs_free']);

    const second = await reconcile(world);
    expect(second).toMatchObject({ inserted: 0, unhealed: 0, complete: true });
    expect(await d1Ledger(database).all()).toHaveLength(2);
  });

  it('leaves 55 places for sale and the run complete after ten test bookings', async () => {
    const world = emptyWorld();
    const has = stripeHas(world);
    has.payment({ sessionId: 'cs_paid', created: T });
    for (let i = 0; i < 10; i += 1) {
      const free = freeSession({
        sessionId: `cs_free_${String(i)}`,
        created: T,
      });
      world.sessions.push({
        ...free.data.object,
        created: T,
        status: 'complete',
      });
    }
    const run = await reconcile(world);
    expect(run).toMatchObject({
      complete: true,
      unhealed: 0,
      stripePlaces: 1,
      recordPlaces: 1,
    });
    const view = viewIn(await d1Ledger(database).all());
    expect(view.attendees).toHaveLength(1);
    expect(view.testBookings).toHaveLength(10);
  });
});

describe('the confirmation email for a test booking', () => {
  let stack: Stack;
  beforeEach(() => {
    stack = d1Stack(database);
  });

  it('sends one email, shows $0.00 and says it is a test that holds no place', async () => {
    const event = freeSession({
      sessionId: 'cs_free',
      workshop: WORKSHOP.stripeLookupKey,
    });
    await recordEvent(stack.ledger, event, NOW_MS);
    await recordEvent(stack.ledger, event, NOW_MS);
    await drainDue(stack.deps);
    await drainDue(stack.deps);
    expect(stack.sender.delivered).toHaveLength(1);
    const { text, html } = stack.sender.delivered[0] ?? { text: '', html: '' };
    expect(text).toContain('Paid: $0.00');
    expect(text).toMatch(/test booking/i);
    expect(text).toMatch(/holds no place/i);
    expect(html).toMatch(/test booking/i);
  });

  it('does not say it is a test booking for a paid one', () => {
    const row = rowOf(sessionEvent({ sessionId: 'cs_paid' })) as PaymentRow;
    const { text } = renderConfirmation({
      workshop: WORKSHOP,
      site: SITE,
      payment: row,
    });
    expect(text).not.toMatch(/test booking/i);
    expect(text).toContain('Booking confirmed');
  });
});

describe('the organiser notice for a test booking', () => {
  const notice = (event: ReturnType<typeof sessionEvent>) =>
    renderOrganiserNotice({
      workshop: WORKSHOP,
      payment: rowOf(event) as PaymentRow,
      bookingNumber: 3,
      placesTaken: 2,
    });

  it('says in the subject, the text and the HTML that it is a test booking that holds no place', () => {
    const { subject, text, html } = notice(freeSession({ sessionId: 'cs_f' }));
    for (const part of [subject, text, html]) {
      expect(part).toMatch(/test booking, holds no place/i);
    }
  });

  it('says nothing of the kind for a paid booking', () => {
    const { subject, text, html } = notice(
      sessionEvent({ sessionId: 'cs_p', paymentLink: TEST_LINK }),
    );
    for (const part of [subject, text, html]) {
      expect(part).not.toMatch(/test booking/i);
    }
    expect(subject).toBe(
      `Booking 3 of ${String(WORKSHOP.capacity)}: ${WORKSHOP.title}`,
    );
  });
});

describe('a free checkout as real Stripe reports it, through the webhook', () => {
  it('holds no place, takes no number and tells the buyer and the organisers it is a test', async () => {
    const stack = d1Stack(database, ORGANISERS);
    const h = harness(stack.ledger);
    const at = (n: number) => ({
      sessionId: `cs_${String(n)}`,
      email: `buyer${String(n)}@example.com`,
      created: NOW_S - 10_000 + n * 100,
    });
    await h.deliver(bookingEvent(at(1)));
    const free = sessionEvent({
      sessionId: 'cs_free',
      paymentIntent: null,
      amount: 0,
      testBooking: true,
      workshop: WORKSHOP.stripeLookupKey,
      created: NOW_S - 10_000 + 150,
    });
    expect(free.data.object.payment_status).toBe('paid');
    expect((await h.deliver(free)).status).toBe(200);
    await h.deliver(bookingEvent(at(2)));
    await drainDue(stack.deps);

    const rows = await selectLedgerRows(database.db);
    const view = ledgerView(rows, {
      linkIds: [],
      workshop: WORKSHOP.stripeLookupKey,
    });
    expect(view.attendees.map((a) => a.sessionId)).toEqual(['cs_1', 'cs_2']);
    expect(view.testBookings.map((b) => b.sessionId)).toEqual(['cs_free']);
    expect(bookingNumber(rows, SCOPE, 'cs_free')).toBeUndefined();

    const sentFor = (key: string) =>
      stack.sender.calls.find((c) => c.idempotencyKey === key);
    const confirmation = sentFor('confirmation:cs_free');
    expect(confirmation?.text).toMatch(/test booking/i);
    expect(confirmation?.text).toMatch(/holds no place/i);
    expect(sentFor('organiser-notice:cs_free')?.subject).toBe(
      `Test booking, holds no place: ${WORKSHOP.title}`,
    );
    const capacity = String(WORKSHOP.capacity);
    expect(sentFor('organiser-notice:cs_2')?.subject).toBe(
      `Booking 2 of ${capacity}: ${WORKSHOP.title}`,
    );

    const door = buildDoorList(rows, {
      ...DOOR_WORKSHOP,
      label: WORKSHOP.stripeLookupKey,
    });
    expect(door.taken).toBe(2);
    expect(door.bookings.map((b) => b.email)).toEqual([
      'buyer1@example.com',
      'buyer2@example.com',
    ]);
  });
});

describe('what makes a payment row a test booking', () => {
  it('still counts a row Stripe marked no_payment_required', () => {
    const row = rowOf(
      sessionEvent({
        paymentStatus: 'no_payment_required',
        paymentIntent: null,
        amount: 0,
      }),
    );
    expect(isTestBooking(row)).toBe(true);
  });

  it('never counts a paid row with an amount above zero', () => {
    expect(isTestBooking(rowOf(sessionEvent({ amount: 1 })))).toBe(false);
    expect(isTestBooking(rowOf(sessionEvent({ amount: 6500 })))).toBe(false);
  });
});
