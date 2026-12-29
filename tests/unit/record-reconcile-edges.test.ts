import { describe, expect, it } from 'vitest';
import type { WorkshopScope } from '../../src/record/derive';
import type { StripeEventLike } from '../../src/record/classify';
import type { Ledger } from '../../src/record/ledger';
import {
  BUDGET,
  runReconcile,
  type ListedObject,
  type Page,
  type StripeRecordReader,
} from '../../src/record/reconcile';
import type { Run, RunLog } from '../../src/record/run-log';
import { StripePermissionDenied } from '../../src/stripe/gateway';
import {
  NOW_S,
  SCOPE,
  memoryLedger,
  refundEvent,
  rowOf,
  sessionEvent,
} from './support/record';
import { StrictStripe, emptyWorld, stripeHas } from './support/stripe-reader';

const T = NOW_S - 1000;

const nothing = <I>(): Promise<Page<I>> =>
  Promise.resolve({ items: [], hasMore: false });

const emptyReader = (): StripeRecordReader => ({
  events: () => nothing<StripeEventLike>(),
  sessions: () => nothing<ListedObject>(),
  refunds: () => nothing<ListedObject>(),
  disputes: () => nothing<ListedObject>(),
});

const runLog: RunLog = {
  append: () => Promise.resolve(),
  latest: () => Promise.resolve(null),
};

async function reconcile(
  reader: StripeRecordReader,
  options: {
    ledger?: Ledger;
    baseCalls?: number;
    scope?: WorkshopScope;
  } = {},
) {
  const logs: Record<string, unknown>[] = [];
  const ledger = options.ledger ?? memoryLedger();
  const run: Run = await runReconcile({
    reader,
    ledger,
    runLog,
    scope: options.scope ?? SCOPE,
    observedAt: NOW_S,
    baseCalls: options.baseCalls ?? 0,
    log: (line) => logs.push(line),
  });
  return { run, logs, ledger };
}

const eventIdsIn = async (ledger: Ledger) =>
  (await ledger.all()).map((row) => row.eventId).sort();

const counting = (reader: StripeRecordReader) => {
  const calls: string[] = [];
  const wrapped: StripeRecordReader = {
    events: (q) => (calls.push('events'), reader.events(q)),
    sessions: (q) => (calls.push('sessions'), reader.sessions(q)),
    refunds: (q) => (calls.push('refunds'), reader.refunds(q)),
    disputes: (q) => (calls.push('disputes'), reader.disputes(q)),
  };
  return { calls, wrapped };
};

describe('the call budget that earlier calls of the invocation already spent', () => {
  it('reads nothing and reports the run incomplete when the invocation has already used every call', async () => {
    const { calls, wrapped } = counting(emptyReader());
    const { run, logs } = await reconcile(wrapped, {
      baseCalls: BUDGET.stripeCalls,
    });
    expect(calls).toEqual([]);
    expect(run).toMatchObject({
      complete: false,
      stripeCalls: BUDGET.stripeCalls,
    });
    expect(logs).toContainEqual({
      event: 'reconcile',
      list: 'sessions',
      outcome: 'call-budget',
    });
  });

  it('makes the one call that is left and no more', async () => {
    const { calls, wrapped } = counting(emptyReader());
    const { run, logs } = await reconcile(wrapped, {
      baseCalls: BUDGET.stripeCalls - 1,
    });
    expect(calls).toEqual(['sessions']);
    expect(run).toMatchObject({
      complete: false,
      stripeCalls: BUDGET.stripeCalls,
    });
    expect(logs).toContainEqual({
      event: 'reconcile',
      list: 'events',
      outcome: 'call-budget',
    });
  });

  it('logs no budget stop and reads every list when the calls are not short', async () => {
    const { calls, wrapped } = counting(emptyReader());
    const { run, logs } = await reconcile(wrapped);
    expect(calls).toEqual(['sessions', 'events', 'events']);
    expect(run).toMatchObject({ complete: true, unhealed: 0 });
    expect(logs).toEqual([]);
  });
});

describe('a list Stripe cannot give', () => {
  it('names a key that lacks the permission differently from any other failure', async () => {
    const denied: StripeRecordReader = {
      ...emptyReader(),
      events: () =>
        Promise.reject(new StripePermissionDenied('events', 'no access')),
    };
    const broken: StripeRecordReader = {
      ...emptyReader(),
      events: () => Promise.reject(new Error('socket hang up')),
    };
    const first = await reconcile(denied);
    const second = await reconcile(broken);
    expect(first.logs).toEqual([
      { event: 'reconcile', list: 'events', outcome: 'permission' },
      { event: 'reconcile', list: 'customer-events', outcome: 'permission' },
    ]);
    expect(second.logs).toEqual([
      { event: 'reconcile', list: 'events', outcome: 'error' },
      { event: 'reconcile', list: 'customer-events', outcome: 'error' },
    ]);
    expect(first.run.complete).toBe(false);
    expect(second.run.complete).toBe(false);
  });

  it('stops at a page that says more remain but holds nothing, and reports the run incomplete', async () => {
    const hollow: StripeRecordReader = {
      ...emptyReader(),
      sessions: () => Promise.resolve({ items: [], hasMore: true }),
    };
    const { calls, wrapped } = counting(hollow);
    const { run } = await reconcile(wrapped);
    expect(calls.filter((name) => name === 'sessions')).toHaveLength(1);
    expect(run.complete).toBe(false);
    expect(run.unhealed).toBeGreaterThan(0);
  });

  it('logs the page cap for a list that never ends, and not for one that ends on the last page allowed', async () => {
    let served = 0;
    // Only the money list is long here; the customer list is empty.
    const moneyList = (types: readonly string[]) =>
      !types.includes('customer.updated');
    const endless: StripeRecordReader = {
      ...emptyReader(),
      events: (query) => {
        if (!moneyList(query.types)) return nothing<StripeEventLike>();
        served += 1;
        return Promise.resolve({
          items: [
            {
              id: `evt_x${String(served)}`,
              type: 'x',
              created: T,
              data: { object: {} },
            },
          ],
          hasMore: true,
        });
      },
    };
    const capped = await reconcile(endless);
    expect(served).toBe(BUDGET.pagesPerList);
    expect(capped.logs).toEqual([
      { event: 'reconcile', list: 'events', outcome: 'page-cap' },
    ]);
    expect(capped.run.complete).toBe(false);

    let pages = 0;
    const exact: StripeRecordReader = {
      ...emptyReader(),
      events: (query) => {
        if (!moneyList(query.types)) return nothing<StripeEventLike>();
        pages += 1;
        return Promise.resolve({
          items: [
            {
              id: `evt_y${String(pages)}`,
              type: 'x',
              created: T,
              data: { object: {} },
            },
          ],
          hasMore: pages < BUDGET.pagesPerList,
        });
      },
    };
    const whole = await reconcile(exact);
    expect(pages).toBe(BUDGET.pagesPerList);
    expect(whole.logs).toEqual([]);
    expect(whole.run.complete).toBe(true);
  });

  it('counts the refund and dispute lists as unread when the sessions that set their start cannot be read', async () => {
    const world = emptyWorld();
    const reader = new StrictStripe(world);
    reader.denied.add('sessions');
    const { run } = await reconcile(reader);
    expect(run).toMatchObject({ complete: false, unhealed: 3 });
  });

  it('counts nothing as unread when the workshop simply has no sessions yet', async () => {
    const { run } = await reconcile(new StrictStripe(emptyWorld()));
    expect(run).toMatchObject({ complete: true, unhealed: 0 });
  });
});

describe('an object Stripe lists that the record cannot read', () => {
  it('counts an unreadable event as not healed and still stores the readable ones', async () => {
    const world = emptyWorld();
    stripeHas(world).payment({ sessionId: 'cs_good', created: T });
    world.events.push({
      id: 'evt_bad',
      type: 'checkout.session.completed',
      created: T + 1,
      data: { object: { id: 'cs_garbled' } },
    });
    const { run, ledger } = await reconcile(new StrictStripe(world));
    expect(run).toMatchObject({
      inserted: 1,
      recordPlaces: 1,
      unhealed: 1,
      complete: true,
    });
    expect(await eventIdsIn(ledger)).toHaveLength(1);
  });

  it('counts an unreadable session as not healed and not as a place', async () => {
    const world = emptyWorld();
    stripeHas(world).payment({ sessionId: 'cs_fine', created: T });
    world.sessions.push({
      id: 'cs_garbled',
      payment_link: 'plink_early',
      status: 'complete',
      created: T + 1,
    });
    const { run } = await reconcile(new StrictStripe(world));
    expect(run).toMatchObject({
      stripePlaces: 1,
      recordPlaces: 1,
      unhealed: 1,
    });
  });

  it('counts an unreadable refund as not healed', async () => {
    const world = emptyWorld();
    stripeHas(world).payment({ sessionId: 'cs_pr', created: T });
    world.refunds.push({ id: 're_garbled', created: T + 1 });
    const { run } = await reconcile(new StrictStripe(world));
    expect(run).toMatchObject({ recordPlaces: 1, unhealed: 1, inserted: 1 });
  });

  it('counts an unreadable dispute as not healed', async () => {
    const world = emptyWorld();
    stripeHas(world).payment({ sessionId: 'cs_pd', created: T });
    world.disputes.push({ id: 'dp_garbled', created: T + 1 });
    const { run } = await reconcile(new StrictStripe(world));
    expect(run).toMatchObject({ recordPlaces: 1, unhealed: 1, inserted: 1 });
  });
});

describe('which facts a run stores first when it cannot store them all', () => {
  const over = BUDGET.inserts + 2;

  it('stores events of the same moment in event id order, and the rest on the next run', async () => {
    const world = emptyWorld();
    for (let n = 0; n < over; n += 1) {
      stripeHas(world).payment({
        sessionId: `cs_tie_${String(n)}`,
        eventId: `evt_tie_${String(n).padStart(2, '0')}`,
        created: T,
      });
    }
    const reader = new StrictStripe(world);
    const first = await reconcile(reader);
    const expected = Array.from(
      { length: over },
      (_, n) => `evt_tie_${String(n).padStart(2, '0')}`,
    );
    expect(await eventIdsIn(first.ledger)).toEqual(
      expected.slice(0, BUDGET.inserts),
    );
    expect(first.run).toMatchObject({
      inserted: BUDGET.inserts,
      recordPlaces: BUDGET.inserts,
      unhealed: 2,
    });
    const second = await reconcile(reader, { ledger: first.ledger });
    expect(await eventIdsIn(second.ledger)).toEqual(expected);
    expect(second.run).toMatchObject({ inserted: 2, unhealed: 0 });
  });

  it('stores earlier events before later ones, whatever their id', async () => {
    const world = emptyWorld();
    for (let n = 0; n < over; n += 1) {
      stripeHas(world).payment({
        sessionId: `cs_time_${String(n)}`,
        eventId: `evt_time_${String(over - n).padStart(2, '0')}`,
        created: T + n,
      });
    }
    const { ledger } = await reconcile(new StrictStripe(world));
    const stored = await eventIdsIn(ledger);
    expect(stored).not.toContain('evt_time_01');
    expect(stored).not.toContain('evt_time_02');
    expect(stored).toContain('evt_time_03');
    expect(stored).toHaveLength(BUDGET.inserts);
  });

  it('stores the payment of a place before refunds that came earlier', async () => {
    const world = emptyWorld();
    const has = stripeHas(world);
    for (let n = 0; n < BUDGET.inserts; n += 1) {
      has.refund({
        refundId: `re_early_${String(n)}`,
        eventId: `evt_refund_${String(n)}`,
        created: T + 200 + n,
      });
    }
    has.payment({
      sessionId: 'cs_late',
      eventId: 'evt_payment_late',
      created: T + 300,
    });
    world.refunds.length = 0;
    const { run, ledger } = await reconcile(new StrictStripe(world));
    expect(await eventIdsIn(ledger)).toContain('evt_payment_late');
    expect(run).toMatchObject({ recordPlaces: 1, stripePlaces: 1 });
  });
});

describe('what a run says it left when it ran out of inserts', () => {
  it('counts facts that are not places as not healed, one each', async () => {
    const world = emptyWorld();
    const has = stripeHas(world);
    for (let n = 0; n < BUDGET.inserts; n += 1) {
      has.payment({ sessionId: `cs_full_${String(n)}`, created: T + n });
    }
    for (let n = 0; n < 3; n += 1) {
      has.refund({
        refundId: `re_left_${String(n)}`,
        created: T + 100 + n,
      });
    }
    const { run } = await reconcile(new StrictStripe(world));
    expect(run).toMatchObject({
      inserted: BUDGET.inserts,
      recordPlaces: BUDGET.inserts,
      stripePlaces: BUDGET.inserts,
      unhealed: 3,
    });
  });

  it('counts a payment failure of a place as left over beside the place it leaves missing', async () => {
    const world = emptyWorld();
    const has = stripeHas(world);
    for (let n = 0; n < BUDGET.inserts; n += 1) {
      has.payment({ sessionId: `cs_ok_${String(n)}`, created: T + n });
    }
    has.payment({
      sessionId: 'cs_failed',
      created: T + 500,
      listedEvent: false,
    });
    world.events.push(
      sessionEvent({
        type: 'checkout.session.async_payment_failed',
        sessionId: 'cs_failed',
        created: T + 501,
      }),
    );
    const { run } = await reconcile(new StrictStripe(world));
    expect(run).toMatchObject({
      inserted: BUDGET.inserts,
      stripePlaces: BUDGET.inserts + 1,
      recordPlaces: BUDGET.inserts,
      unhealed: 2,
    });
  });

  it('counts a payment event that is no listed place as left over, one each', async () => {
    const world = emptyWorld();
    const has = stripeHas(world);
    for (let n = 0; n < BUDGET.inserts + 2; n += 1) {
      has.payment({ sessionId: `cs_ev_${String(n)}`, created: T + n });
    }
    world.sessions.length = 0;
    has.payment({
      sessionId: 'cs_listed',
      created: T + 900,
      listedEvent: false,
    });
    const { run } = await reconcile(new StrictStripe(world));
    expect(run).toMatchObject({
      inserted: BUDGET.inserts,
      stripePlaces: 1,
      unhealed: 3,
    });
  });
});

describe('an append that fails during a run', () => {
  const failingOn = (eventId: string): Ledger => {
    const inner = memoryLedger();
    return {
      all: () => inner.all(),
      append: (row) =>
        row.eventId === eventId
          ? Promise.reject(new Error('d1 unavailable'))
          : inner.append(row),
    };
  };

  it('is reported in the log and counted as not healed for a refund, and in neither count of facts for a place', async () => {
    const world = emptyWorld();
    const has = stripeHas(world);
    has.payment({
      sessionId: 'cs_a',
      eventId: 'evt_pay_a',
      paymentIntent: 'pi_a',
      created: T,
    });
    has.refund({
      refundId: 're_a',
      eventId: 'evt_ref_a',
      paymentIntent: 'pi_a',
      created: T + 5,
    });
    const refundFails = await reconcile(new StrictStripe(world), {
      ledger: failingOn('evt_ref_a'),
    });
    expect(refundFails.logs).toContainEqual({
      event: 'reconcile',
      outcome: 'append-failed',
    });
    expect(refundFails.run).toMatchObject({
      inserted: 1,
      recordPlaces: 1,
      unhealed: 1,
    });

    const paymentFails = await reconcile(new StrictStripe(world), {
      ledger: failingOn('evt_pay_a'),
    });
    expect(paymentFails.run).toMatchObject({
      recordPlaces: 0,
      stripePlaces: 1,
      unhealed: 1,
    });
  });

  it('logs nothing about appends when every append works', async () => {
    const world = emptyWorld();
    stripeHas(world).payment({ sessionId: 'cs_calm', created: T });
    const { logs } = await reconcile(new StrictStripe(world));
    expect(logs).toEqual([]);
  });
});

const writesOf = (inner: Ledger) => {
  const written: string[] = [];
  const ledger: Ledger = {
    all: () => inner.all(),
    append: (row) => (written.push(row.eventId), inner.append(row)),
  };
  return { written, ledger };
};

const preloaded = async (...events: StripeEventLike[]) => {
  const inner = memoryLedger();
  for (const event of events) await inner.append(rowOf(event));
  return writesOf(inner);
};

describe('a fact the record already holds is not written again', () => {
  it('skips an event under a new id when the record holds the same refund state', async () => {
    const world = emptyWorld();
    const has = stripeHas(world);
    const payment = has.payment({
      sessionId: 'cs_t',
      paymentIntent: 'pi_t',
      created: T,
    });
    const heard = refundEvent({
      type: 'refund.updated',
      refundId: 're_t',
      eventId: 'evt_heard',
      paymentIntent: 'pi_t',
      status: 'succeeded',
      created: T + 5,
    });
    has.refund({
      type: 'refund.updated',
      refundId: 're_t',
      eventId: 'evt_again',
      paymentIntent: 'pi_t',
      status: 'succeeded',
      created: T + 5,
    });
    const { written, ledger } = await preloaded(payment, heard);
    const { run } = await reconcile(new StrictStripe(world), { ledger });
    expect(written).toEqual([]);
    expect(run).toMatchObject({ inserted: 0, unhealed: 0, complete: true });
  });

  it('writes the same refund state once, not once per event Stripe lists for it', async () => {
    const world = emptyWorld();
    const has = stripeHas(world);
    has.payment({ sessionId: 'cs_tw', paymentIntent: 'pi_tw', created: T });
    for (const id of ['evt_first', 'evt_second']) {
      has.refund({
        type: 'refund.updated',
        refundId: 're_tw',
        eventId: id,
        paymentIntent: 'pi_tw',
        status: 'succeeded',
        created: T + 5,
      });
    }
    const { written, ledger } = await preloaded();
    const { run } = await reconcile(new StrictStripe(world), { ledger });
    expect(written).toHaveLength(2);
    expect(run.unhealed).toBe(0);
  });

  it('writes an event id the record holds never again, whatever Stripe says it carried', async () => {
    const world = emptyWorld();
    const held = sessionEvent({
      sessionId: 'cs_id',
      eventId: 'evt_held',
      created: T,
    });
    world.events.push(
      refundEvent({ eventId: 'evt_held', refundId: 're_id', created: T + 1 }),
    );
    const { written, ledger } = await preloaded(held);
    await reconcile(new StrictStripe(world), { ledger });
    expect(written).toEqual([]);
  });

  it('writes one of two listed events that share an id', async () => {
    const world = emptyWorld();
    for (const sessionId of ['cs_one', 'cs_two']) {
      world.events.push(
        sessionEvent({ eventId: 'evt_twin', sessionId, created: T }),
      );
    }
    const { written, ledger } = await preloaded();
    await reconcile(new StrictStripe(world), { ledger });
    expect(written).toEqual(['evt_twin']);
  });

  it('writes no second row for a session the record holds through a later payment event', async () => {
    const world = emptyWorld();
    stripeHas(world).payment({
      sessionId: 'cs_slow',
      created: T,
      listedEvent: false,
    });
    const slow = sessionEvent({
      type: 'checkout.session.async_payment_succeeded',
      sessionId: 'cs_slow',
      created: T + 60,
    });
    const { written, ledger } = await preloaded(slow);
    const { run } = await reconcile(new StrictStripe(world), { ledger });
    expect(written).toEqual([]);
    expect(run).toMatchObject({ recordPlaces: 1, inserted: 0, unhealed: 0 });
  });

  it('counts an unreadable session listed under two links once', async () => {
    const twoLinks: WorkshopScope = {
      linkIds: ['plink_early', 'plink_standard'],
      workshop: SCOPE.workshop,
    };
    const garbled: ListedObject = { id: 'cs_twice', created: T };
    const reader: StripeRecordReader = {
      ...emptyReader(),
      sessions: () => Promise.resolve({ items: [garbled], hasMore: false }),
    };
    const { run } = await reconcile(reader, { scope: twoLinks });
    expect(run.unhealed).toBe(1);
  });
});

describe('a fact the record holds under another event type is still stored', () => {
  it('stores a refund.updated for a refund state the record holds only as refund.created', async () => {
    const world = emptyWorld();
    const has = stripeHas(world);
    const payment = has.payment({
      sessionId: 'cs_ty',
      paymentIntent: 'pi_ty',
      created: T,
    });
    const created = refundEvent({
      refundId: 're_ty',
      eventId: 'evt_created',
      paymentIntent: 'pi_ty',
      created: T + 5,
    });
    has.refund({
      type: 'refund.updated',
      refundId: 're_ty',
      eventId: 'evt_updated',
      paymentIntent: 'pi_ty',
      created: T + 6,
    });
    const { written, ledger } = await preloaded(payment, created);
    const { run } = await reconcile(new StrictStripe(world), { ledger });
    expect(written).toEqual(['evt_updated']);
    expect(run.inserted).toBe(1);
  });
});

describe('the identity of a fact Stripe lists and the webhook never sent', () => {
  it('is stable for a session, and differs by state for a refund and a dispute, so a state that moves on is stored', async () => {
    const world = emptyWorld();
    const has = stripeHas(world);
    has.payment({
      sessionId: 'cs_s',
      paymentIntent: 'pi_s',
      created: T,
      listedEvent: false,
    });
    has.refund({
      refundId: 're_s',
      paymentIntent: 'pi_s',
      status: 'pending',
      created: T + 5,
      listedEvent: false,
    });
    has.dispute({
      disputeId: 'dp_s',
      paymentIntent: 'pi_s',
      status: 'needs_response',
      created: T + 6,
      listedEvent: false,
    });
    const ledger = memoryLedger();
    await reconcile(new StrictStripe(world), { ledger });
    expect(await eventIdsIn(ledger)).toEqual([
      'recon:charge.dispute.updated:dp_s:needs_response',
      'recon:checkout.session.completed:cs_s',
      'recon:refund.updated:re_s:pending',
    ]);

    has.refund({
      refundId: 're_s',
      paymentIntent: 'pi_s',
      status: 'succeeded',
      created: T + 5,
      listedEvent: false,
    });
    has.dispute({
      disputeId: 'dp_s',
      paymentIntent: 'pi_s',
      status: 'won',
      created: T + 6,
      listedEvent: false,
    });
    const second = await reconcile(new StrictStripe(world), { ledger });
    expect(second.run).toMatchObject({ inserted: 2, unhealed: 0 });
    expect(await eventIdsIn(ledger)).toEqual([
      'recon:charge.dispute.updated:dp_s:needs_response',
      'recon:charge.dispute.updated:dp_s:won',
      'recon:checkout.session.completed:cs_s',
      'recon:refund.updated:re_s:pending',
      'recon:refund.updated:re_s:succeeded',
    ]);
    const third = await reconcile(new StrictStripe(world), { ledger });
    expect(third.run).toMatchObject({ inserted: 0, unhealed: 0 });
  });
});

describe('what a run stamps on the rows it stores', () => {
  it('stamps them with the moment of the run in milliseconds', async () => {
    const world = emptyWorld();
    stripeHas(world).payment({ sessionId: 'cs_stamp', created: T });
    const { ledger } = await reconcile(new StrictStripe(world));
    const rows = await ledger.all();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.storedAt).toBe(NOW_S * 1000);
  });

  it('does not count as inserted a row another writer stored between the read and the write', async () => {
    const world = emptyWorld();
    stripeHas(world).payment({ sessionId: 'cs_race', created: T });
    const raced: Ledger = {
      all: () => Promise.resolve([]),
      append: () => Promise.resolve('duplicate'),
    };
    const { run } = await reconcile(new StrictStripe(world), {
      ledger: raced,
    });
    expect(run.inserted).toBe(0);
  });
});

describe('the order of facts of the same kind and moment', () => {
  const ids = (count: number) =>
    Array.from(
      { length: count },
      (_, n) => `evt_ord_${String(n).padStart(2, '0')}`,
    );
  const over = BUDGET.inserts + 2;

  it.each([
    ['ascending', ids(over)],
    ['descending', ids(over).reverse()],
  ])(
    'stores the lowest event ids first when Stripe lists them %s',
    async (_name, order) => {
      const events = order.map((eventId, n) =>
        sessionEvent({ eventId, sessionId: `cs_ord_${String(n)}`, created: T }),
      );
      const reader: StripeRecordReader = {
        ...emptyReader(),
        events: () => Promise.resolve({ items: events, hasMore: false }),
      };
      const { ledger } = await reconcile(reader);
      expect(await eventIdsIn(ledger)).toEqual(
        ids(over).slice(0, BUDGET.inserts),
      );
    },
  );
});

describe('what the refund and dispute lists are asked for', () => {
  it.each([
    ['oldest first', [T, T + 100]],
    ['newest first', [T + 100, T]],
  ])(
    'starts both at the earliest session of the workshop when Stripe lists the sessions %s',
    async (_order, createdTimes) => {
      const asked: { list: string; createdGte: number }[] = [];
      const reader: StripeRecordReader = {
        ...emptyReader(),
        sessions: () =>
          Promise.resolve({
            items: createdTimes.map((created, index) => ({
              id: `cs_${String(index)}`,
              created,
            })),
            hasMore: false,
          }),
        refunds: (query) => {
          asked.push({ list: 'refunds', createdGte: query.createdGte });
          return nothing<ListedObject>();
        },
        disputes: (query) => {
          asked.push({ list: 'disputes', createdGte: query.createdGte });
          return nothing<ListedObject>();
        },
      };
      await reconcile(reader);
      expect(asked).toEqual([
        { list: 'refunds', createdGte: T },
        { list: 'disputes', createdGte: T },
      ]);
    },
  );

  it.each(['refunds', 'disputes'] as const)(
    'names the %s list when the key may not read it',
    async (list) => {
      const world = emptyWorld();
      stripeHas(world).payment({ sessionId: 'cs_named', created: T });
      const reader = new StrictStripe(world);
      reader.denied.add(list);
      const { logs } = await reconcile(reader);
      expect(logs).toEqual([
        { event: 'reconcile', list, outcome: 'permission' },
      ]);
    },
  );
});
