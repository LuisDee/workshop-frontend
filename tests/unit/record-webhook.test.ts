import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Ledger } from '../../src/record/ledger';
import {
  NOW_S,
  attendeesIn as attendees,
  viewIn,
  OTHER_SECRET,
  blockNetwork,
  chargeRefundedEvent,
  d1Ledger,
  disputeEvent,
  harness,
  openDatabase,
  refundEvent,
  sessionEvent,
  signedRequest,
  type TestDatabase,
} from './support/record';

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

const rows = () => d1Ledger(database).all();

describe('Stripe calls the webhook', () => {
  it('stores a paid checkout, answers 200, and the buyer shows up as paid', async () => {
    const h = harness(d1Ledger(database));
    const response = await h.deliver(
      sessionEvent({ sessionId: 'cs_1', instagram: '@ana.dances' }),
    );
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('inserted');
    expect(attendees(await rows())).toMatchObject([
      {
        sessionId: 'cs_1',
        name: 'Ana Dancer',
        email: 'ana@example.test',
        instagram: '@ana.dances',
        paidAmount: 6500,
        state: 'paid',
      },
    ]);
  });

  it('keeps the Instagram handle empty when the buyer left none', async () => {
    const h = harness(d1Ledger(database));
    await h.deliver(sessionEvent({ instagram: null }));
    expect((await rows())[0]).toMatchObject({ instagram: null });
  });

  it('answers 200 to a repeat delivery and changes nothing', async () => {
    const h = harness(d1Ledger(database));
    const event = sessionEvent();
    await h.deliver(event);
    const again = await h.deliver(event);
    expect(again.status).toBe(200);
    expect(await again.text()).toBe('duplicate');
    expect(await rows()).toHaveLength(1);
  });

  it('answers 200 to a twin event and keeps one row', async () => {
    const h = harness(d1Ledger(database));
    await h.deliver(sessionEvent({ sessionId: 'cs_1', eventId: 'evt_a' }));
    const twin = await h.deliver(
      sessionEvent({ sessionId: 'cs_1', eventId: 'evt_b' }),
    );
    expect(twin.status).toBe(200);
    expect(await rows()).toHaveLength(1);
  });

  it('stores one row when the same delivery arrives ten times at once', async () => {
    const h = harness(d1Ledger(database));
    const event = sessionEvent();
    const responses = await Promise.all(
      Array.from({ length: 10 }, () => h.deliver(event)),
    );
    expect(responses.map((r) => r.status)).toEqual(Array(10).fill(200));
    expect(await rows()).toHaveLength(1);
  });

  it('records nothing for an unpaid checkout, then records the payment when the async payment succeeds', async () => {
    const h = harness(d1Ledger(database));
    const unpaid = await h.deliver(
      sessionEvent({ sessionId: 'cs_1', paymentStatus: 'unpaid' }),
    );
    expect(unpaid.status).toBe(200);
    expect(await unpaid.text()).toBe('ignored');
    expect(await rows()).toHaveLength(0);
    await h.deliver(
      sessionEvent({
        sessionId: 'cs_1',
        type: 'checkout.session.async_payment_succeeded',
        paymentStatus: 'paid',
      }),
    );
    expect(attendees(await rows())).toMatchObject([
      { sessionId: 'cs_1', state: 'paid' },
    ]);
  });

  it('records a checkout that needs no payment', async () => {
    const h = harness(d1Ledger(database));
    await h.deliver(
      sessionEvent({ paymentStatus: 'no_payment_required', amount: 0 }),
    );
    expect(await rows()).toHaveLength(1);
  });

  it('shows a failed async payment as failed', async () => {
    const h = harness(d1Ledger(database));
    await h.deliver(
      sessionEvent({
        sessionId: 'cs_1',
        type: 'checkout.session.async_payment_failed',
        paymentStatus: 'unpaid',
      }),
    );
    expect(attendees(await rows())).toMatchObject([
      { sessionId: 'cs_1', state: 'failed', paidAmount: 0 },
    ]);
  });

  it('shows a refund that arrives before its payment as unmatched money, then folds it in when the payment lands', async () => {
    const h = harness(d1Ledger(database));
    await h.deliver(refundEvent({ paymentIntent: 'pi_cs_1', amount: 6500 }));
    expect(viewIn(await rows())).toMatchObject({
      attendees: [],
      unmatched: [{ kind: 'refund', paymentIntent: 'pi_cs_1', amount: 6500 }],
    });
    await h.deliver(sessionEvent({ sessionId: 'cs_1' }));
    expect(attendees(await rows())).toMatchObject([
      { sessionId: 'cs_1', state: 'refunded', refundedAmount: 6500 },
    ]);
  });

  it('shows a partial refund, then a full one', async () => {
    const h = harness(d1Ledger(database));
    await h.deliver(sessionEvent({ sessionId: 'cs_1' }));
    await h.deliver(
      refundEvent({ refundId: 're_1', paymentIntent: 'pi_cs_1', amount: 2000 }),
    );
    expect(attendees(await rows())[0]).toMatchObject({
      state: 'part_refunded',
      refundedAmount: 2000,
    });
    await h.deliver(
      refundEvent({ refundId: 're_2', paymentIntent: 'pi_cs_1', amount: 4500 }),
    );
    expect(attendees(await rows())[0]).toMatchObject({
      state: 'refunded',
      refundedAmount: 6500,
    });
  });

  it('does not count a refund whose latest state is failed', async () => {
    const h = harness(d1Ledger(database));
    await h.deliver(sessionEvent({ sessionId: 'cs_1' }));
    await h.deliver(
      refundEvent({
        refundId: 're_1',
        paymentIntent: 'pi_cs_1',
        status: 'pending',
        created: NOW_S - 5,
      }),
    );
    await h.deliver(
      refundEvent({
        type: 'refund.failed',
        refundId: 're_1',
        paymentIntent: 'pi_cs_1',
        status: 'failed',
        created: NOW_S - 4,
      }),
    );
    expect(attendees(await rows())[0]).toMatchObject({
      state: 'paid',
      refundedAmount: 0,
    });
  });

  it('shows a dispute opened after a refund as disputed, and paid again once it is won', async () => {
    const h = harness(d1Ledger(database));
    await h.deliver(sessionEvent({ sessionId: 'cs_1' }));
    await h.deliver(
      refundEvent({ refundId: 're_1', paymentIntent: 'pi_cs_1', amount: 2000 }),
    );
    await h.deliver(
      disputeEvent({
        disputeId: 'dp_1',
        paymentIntent: 'pi_cs_1',
        created: NOW_S - 3,
      }),
    );
    expect(attendees(await rows())[0]).toMatchObject({ state: 'disputed' });
    await h.deliver(
      disputeEvent({
        type: 'charge.dispute.closed',
        disputeId: 'dp_1',
        paymentIntent: 'pi_cs_1',
        status: 'won',
        created: NOW_S - 2,
      }),
    );
    expect(attendees(await rows())[0]).toMatchObject({
      state: 'part_refunded',
    });
  });

  it('joins a refund that names only its charge to the payment through the charge refund event', async () => {
    const h = harness(d1Ledger(database));
    await h.deliver(sessionEvent({ sessionId: 'cs_1' }));
    await h.deliver(
      chargeRefundedEvent({
        chargeId: 'ch_1',
        paymentIntent: 'pi_cs_1',
        amountRefunded: 6500,
      }),
    );
    await h.deliver(
      refundEvent({ refundId: 're_1', charge: 'ch_1', amount: 6500 }),
    );
    const [only] = attendees(await rows());
    expect(only).toMatchObject({ state: 'refunded' });
    expect(attendees(await rows())).toHaveLength(1);
  });

  it('answers 200 and stores nothing for an event type it does not handle', async () => {
    const h = harness(d1Ledger(database));
    const response = await h.deliver({
      id: 'evt_x',
      object: 'event',
      type: 'customer.created',
      created: NOW_S,
      data: { object: { id: 'cus_1' } },
    });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('ignored');
    expect(await rows()).toHaveLength(0);
  });
});

describe('Stripe retries until the row is stored', () => {
  const failing = (inner: Ledger, failures: number): Ledger => {
    let left = failures;
    return {
      all: () => inner.all(),
      append: (row) => {
        if (left > 0) {
          left -= 1;
          return Promise.reject(new Error('D1 is down'));
        }
        return inner.append(row);
      },
    };
  };

  it('answers 500 when the store fails, and the retry stores the row', async () => {
    const ledger = failing(d1Ledger(database), 1);
    const h = harness(ledger);
    const event = sessionEvent();
    expect((await h.deliver(event)).status).toBe(500);
    expect(await rows()).toHaveLength(0);
    expect((await h.deliver(event)).status).toBe(200);
    expect(await rows()).toHaveLength(1);
  });

  it('logs the failure with the event id and no buyer detail', async () => {
    const h = harness(failing(d1Ledger(database), 1));
    await h.deliver(
      sessionEvent({ eventId: 'evt_fail', email: 'secret@example.test' }),
    );
    const text = JSON.stringify(h.logs);
    expect(text).toContain('evt_fail');
    expect(text).not.toContain('secret@example.test');
    expect(text).not.toContain('Ana');
  });

  it('answers 500 for a handled event it cannot read, so it is retried and visible', async () => {
    const h = harness(d1Ledger(database));
    const broken = sessionEvent({ eventId: 'evt_bad' });
    broken.data.object.payment_status = 'surprise';
    const response = await h.deliver(broken);
    expect(response.status).toBe(500);
    expect(await rows()).toHaveLength(0);
    expect(h.logs).toContainEqual(
      expect.objectContaining({ outcome: 'unreadable', eventId: 'evt_bad' }),
    );
  });

  it('answers 500 and stores nothing when the Worker has no signing secret', async () => {
    const h = harness(d1Ledger(database), { secret: undefined });
    expect((await h.deliver(sessionEvent())).status).toBe(500);
    expect(await rows()).toHaveLength(0);
  });
});

describe('the webhook refuses what Stripe would not have signed', () => {
  const REFUSED = { status: 400, body: 'invalid', stored: 0, leaked: false };
  const refused = async (request: Request) => {
    const h = harness(d1Ledger(database));
    const response = await h.handler(request);
    return {
      status: response.status,
      body: await response.text(),
      stored: (await rows()).length,
      leaked: /whsec_|ana@example/.test(JSON.stringify(h.logs)),
    };
  };

  it('a wrong secret', async () => {
    expect(
      await refused(
        await signedRequest(sessionEvent(), { secret: OTHER_SECRET }),
      ),
    ).toEqual(REFUSED);
  });

  it('a body altered after signing', async () => {
    const event = sessionEvent();
    expect(
      await refused(
        await signedRequest(event, {}, JSON.stringify(event) + ' '),
      ),
    ).toEqual(REFUSED);
  });

  it('a body with different content but the same length', async () => {
    const event = sessionEvent({ sessionId: 'cs_aaaa' });
    const swapped = JSON.stringify(event).replace('cs_aaaa', 'cs_bbbb');
    expect(await refused(await signedRequest(event, {}, swapped))).toEqual(
      REFUSED,
    );
  });

  it('a timestamp older than five minutes, even with a good signature', async () => {
    expect(
      await refused(
        await signedRequest(sessionEvent(), { timestamp: NOW_S - 400 }),
      ),
    ).toEqual(REFUSED);
  });

  it('no signature header at all', async () => {
    expect(
      await refused(
        new Request('https://example.test/api/stripe/webhook', {
          method: 'POST',
          body: JSON.stringify(sessionEvent()),
        }),
      ),
    ).toEqual(REFUSED);
  });

  it('an empty signature header', async () => {
    expect(
      await refused(
        new Request('https://example.test/api/stripe/webhook', {
          method: 'POST',
          headers: { 'stripe-signature': '' },
          body: JSON.stringify(sessionEvent()),
        }),
      ),
    ).toEqual(REFUSED);
  });

  it('a signature header with extra whitespace around its parts', async () => {
    const good = await signedRequest(sessionEvent());
    const header = good.headers.get('stripe-signature') ?? '';
    expect(
      await refused(
        new Request(good.url, {
          method: 'POST',
          headers: { 'stripe-signature': header.replace(',', ' , ') },
          body: await good.text(),
        }),
      ),
    ).toEqual(REFUSED);
  });

  it('a body that is not JSON, signed correctly', async () => {
    const h = harness(d1Ledger(database));
    const request = await signedRequest('plain text', {}, 'plain text');
    expect((await h.handler(request)).status).toBe(400);
  });

  it('a get request, with 405', async () => {
    const h = harness(d1Ledger(database));
    const response = await h.handler(
      new Request('https://example.test/api/stripe/webhook'),
    );
    expect(response.status).toBe(405);
    expect(response.headers.get('allow')).toBe('POST');
  });

  it('a signature scheme for another secret in the same header does not rescue a bad one', async () => {
    const good = await signedRequest(sessionEvent());
    const other = await signedRequest(sessionEvent(), { secret: OTHER_SECRET });
    const header = `${other.headers.get('stripe-signature') ?? ''},v0=deadbeef`;
    expect(
      await refused(
        new Request(good.url, {
          method: 'POST',
          headers: { 'stripe-signature': header },
          body: await good.text(),
        }),
      ),
    ).toEqual(REFUSED);
  });
});

describe('a replay inside the five minute window', () => {
  it('verifies again, and the event id stops it from making a second row', async () => {
    const h = harness(d1Ledger(database));
    const event = sessionEvent();
    const first = await signedRequest(event, { timestamp: NOW_S - 200 });
    const replay = await signedRequest(event, { timestamp: NOW_S - 100 });
    expect((await h.handler(first)).status).toBe(200);
    expect(await (await h.handler(replay)).text()).toBe('duplicate');
    expect(await rows()).toHaveLength(1);
  });
});
