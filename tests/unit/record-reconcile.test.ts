import { fc, test } from '@fast-check/vitest';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import type { WorkshopScope } from '../../src/record/derive';
import { ledgerView } from '../../src/record/derive';
import type { Ledger } from '../../src/record/ledger';
import { BUDGET, runReconcile } from '../../src/record/reconcile';
import type { Row } from '../../src/record/row';
import type { Run, RunLog } from '../../src/record/run-log';
import { StripePermissionDenied } from '../../src/stripe/gateway';
import {
  NOW_S,
  SCOPE,
  blockNetwork,
  chargeRefundedEvent,
  d1Ledger,
  d1RunLog,
  harness,
  memoryLedger,
  openDatabase,
  viewIn,
  type TestDatabase,
} from './support/record';
import {
  EVENT_RETENTION_S,
  MAX_PAGE,
  StrictStripe,
  emptyWorld,
  stripeHas,
} from './support/stripe-reader';

vi.setConfig({ testTimeout: 30_000 });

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

const T = NOW_S - 1000;
let stripe: StrictStripe;
const strict = (world = emptyWorld()) => {
  stripe = new StrictStripe(world);
  return stripe;
};
afterEach(() => {
  if (stripe.violations.length > 0) {
    throw new Error(
      `Stripe would have refused: ${stripe.violations.join('; ')}`,
    );
  }
});

const reconcile = (
  reader: StrictStripe,
  ledger: Ledger = d1Ledger(database),
  runLog: RunLog = d1RunLog(database),
  scope: WorkshopScope = SCOPE,
): Promise<Run> =>
  runReconcile({ reader, ledger, runLog, scope, observedAt: NOW_S });

const storedRows = () => d1Ledger(database).all();
const viewNow = async () => viewIn(await storedRows());

describe('the two refund-lag cases the record could not cure alone', () => {
  it.each([
    ['from the event list', true],
    ['from the refund list when the event is older than Stripe keeps', false],
  ])(
    'D1a: a refund whose event never arrived is in the record after one run (%s)',
    async (_name, listedEvent) => {
      const world = emptyWorld();
      const has = stripeHas(world);
      const pi = 'pi_d1a';
      const ch = 'ch_d1a';
      const delivered = [
        has.payment({
          sessionId: 'cs_d1a',
          paymentIntent: pi,
          amount: 6500,
          created: T,
        }),
        has.refund({
          refundId: 're_a',
          paymentIntent: pi,
          charge: ch,
          amount: 1000,
          created: T + 10,
        }),
      ];
      has.refund({
        refundId: 're_b',
        paymentIntent: pi,
        charge: ch,
        amount: 5500,
        created: T + 20,
        listedEvent,
      });
      const snapshot = chargeRefundedEvent({
        chargeId: ch,
        paymentIntent: pi,
        amountRefunded: 6500,
        created: T + 20,
      });
      world.events.push(snapshot);
      const hook = harness(d1Ledger(database));
      for (const event of [...delivered, snapshot]) await hook.deliver(event);

      expect((await viewNow()).attendees).toMatchObject([
        { state: 'part_refunded', refundedAmount: 1000 },
      ]);

      const run = await reconcile(strict(world));
      expect(run).toMatchObject({ inserted: 1, unhealed: 0, complete: true });
      expect((await viewNow()).attendees).toMatchObject([
        { state: 'refunded', refundedAmount: 6500 },
      ]);
    },
  );

  it.each([
    ['from the event list', true],
    ['from the refund list when the event is older than Stripe keeps', false],
  ])(
    'D1b: a refund the charge total counted but whose event never arrived is in the record after one run (%s)',
    async (_name, listedEvent) => {
      const world = emptyWorld();
      const has = stripeHas(world);
      const pi = 'pi_d1b';
      const ch = 'ch_d1b';
      const payment = has.payment({
        sessionId: 'cs_d1b',
        paymentIntent: pi,
        amount: 6500,
        created: T,
      });
      const pending = has.refund({
        refundId: 're_full',
        paymentIntent: pi,
        charge: ch,
        amount: 6500,
        status: 'pending',
        created: T + 10,
      });
      const failed = has.refund({
        type: 'refund.failed',
        refundId: 're_full',
        paymentIntent: pi,
        charge: ch,
        amount: 6500,
        status: 'failed',
        created: T + 20,
      });
      has.refund({
        refundId: 're_part',
        paymentIntent: pi,
        charge: ch,
        amount: 1000,
        created: T + 30,
        listedEvent,
      });
      const snapshot = chargeRefundedEvent({
        chargeId: ch,
        paymentIntent: pi,
        amountRefunded: 1000,
        created: T + 30,
      });
      world.events.push(snapshot);
      const hook = harness(d1Ledger(database));
      for (const event of [payment, pending, failed, snapshot]) {
        await hook.deliver(event);
      }

      expect((await viewNow()).attendees).toMatchObject([
        { state: 'paid', refundedAmount: 0 },
      ]);

      await reconcile(strict(world));
      expect((await viewNow()).attendees).toMatchObject([
        { state: 'part_refunded', refundedAmount: 1000 },
      ]);
    },
  );
});

describe('a payment, refund and dispute the webhook never delivered', () => {
  const missed = (listedEvent: boolean) => {
    const world = emptyWorld();
    const has = stripeHas(world);
    has.payment({
      sessionId: 'cs_gone',
      paymentIntent: 'pi_gone',
      created: T,
      listedEvent,
    });
    has.refund({
      refundId: 're_gone',
      paymentIntent: 'pi_gone',
      amount: 2000,
      created: T + 10,
      listedEvent,
    });
    has.payment({
      sessionId: 'cs_fought',
      paymentIntent: 'pi_fought',
      email: 'bo@example.test',
      created: T + 5,
      listedEvent,
    });
    has.dispute({
      disputeId: 'dp_gone',
      paymentIntent: 'pi_fought',
      created: T + 20,
      listedEvent,
    });
    return world;
  };

  it.each([
    ['listed as events', true],
    ['listed only as objects', false],
  ])(
    'ends up in the record, and the run says how many it filled (%s)',
    async (_name, listedEvent) => {
      const run = await reconcile(strict(missed(listedEvent)));
      expect(run).toMatchObject({
        inserted: 4,
        unhealed: 0,
        complete: true,
        stripePlaces: 2,
        recordPlaces: 2,
      });
      expect((await viewNow()).attendees).toMatchObject([
        { sessionId: 'cs_fought', state: 'disputed' },
        { sessionId: 'cs_gone', state: 'part_refunded', refundedAmount: 2000 },
      ]);
    },
  );

  it.each([[true], [false]])(
    'changes nothing on a second run (events listed: %s)',
    async (listedEvent) => {
      const world = missed(listedEvent);
      await reconcile(strict(world));
      const before = await storedRows();
      const second = await reconcile(strict(world));
      expect(second).toMatchObject({ inserted: 0, unhealed: 0 });
      expect(await storedRows()).toEqual(before);
    },
  );

  it('logs a run even when it found nothing to fill, so a run on time is visible', async () => {
    const world = emptyWorld();
    await reconcile(strict(world));
    await reconcile(strict(world));
    expect(await d1RunLog(database).latest()).toMatchObject({
      inserted: 0,
      unhealed: 0,
      complete: true,
    });
    const { n } = (await database.db
      .prepare('SELECT count(*) AS n FROM reconcile_runs')
      .first<{ n: number }>()) ?? { n: 0 };
    expect(n).toBe(2);
  });

  it('inserts nothing when the webhook already delivered everything', async () => {
    const world = missed(true);
    const hook = harness(d1Ledger(database));
    for (const event of world.events) await hook.deliver(event);
    const before = await storedRows();
    const run = await reconcile(strict(world));
    expect(run).toMatchObject({ inserted: 0, unhealed: 0, complete: true });
    expect(await storedRows()).toEqual(before);
  });

  it('does not count a checkout Stripe lists as unpaid, and records nobody for it', async () => {
    const world = emptyWorld();
    stripeHas(world).payment({
      sessionId: 'cs_wait',
      paymentStatus: 'unpaid',
      created: T,
    });
    const run = await reconcile(strict(world));
    expect(run).toMatchObject({
      stripePlaces: 0,
      recordPlaces: 0,
      inserted: 0,
      unhealed: 0,
    });
  });
});

describe('a state that moved on after the webhook last heard of it', () => {
  it('shows a refund that failed after it was last heard as pending as not refunded', async () => {
    const world = emptyWorld();
    const has = stripeHas(world);
    const payment = has.payment({
      sessionId: 'cs_m',
      paymentIntent: 'pi_m',
      created: T,
    });
    const pending = has.refund({
      refundId: 're_m',
      paymentIntent: 'pi_m',
      amount: 6500,
      status: 'pending',
      created: T + 10,
    });
    has.refund({
      type: 'refund.failed',
      refundId: 're_m',
      paymentIntent: 'pi_m',
      amount: 6500,
      status: 'failed',
      created: T + 20,
      listedEvent: false,
    });
    const hook = harness(d1Ledger(database));
    for (const event of [payment, pending]) await hook.deliver(event);
    expect((await viewNow()).attendees).toMatchObject([{ state: 'refunded' }]);
    await reconcile(strict(world));
    expect((await viewNow()).attendees).toMatchObject([
      { state: 'paid', refundedAmount: 0 },
    ]);
  });

  it('shows a refund that failed as not refunded when Stripe lists it as created before the event the webhook last heard', async () => {
    const world = emptyWorld();
    const has = stripeHas(world);
    const payment = has.payment({
      sessionId: 'cs_o',
      paymentIntent: 'pi_o',
      created: T,
    });
    const pending = has.refund({
      refundId: 're_o',
      paymentIntent: 'pi_o',
      amount: 6500,
      status: 'pending',
      created: T + 30,
    });
    has.refund({
      type: 'refund.failed',
      refundId: 're_o',
      paymentIntent: 'pi_o',
      amount: 6500,
      status: 'failed',
      created: T + 40,
      listedEvent: false,
    });
    world.refunds.splice(
      0,
      world.refunds.length,
      ...world.refunds.map((refund) => ({ ...refund, created: T + 10 })),
    );
    const hook = harness(d1Ledger(database));
    for (const event of [payment, pending]) await hook.deliver(event);
    expect((await viewNow()).attendees).toMatchObject([{ state: 'refunded' }]);
    await reconcile(strict(world));
    expect((await viewNow()).attendees).toMatchObject([
      { state: 'paid', refundedAmount: 0 },
    ]);
  });

  it('shows a dispute won after the webhook last heard it open as paid', async () => {
    const world = emptyWorld();
    const has = stripeHas(world);
    const payment = has.payment({
      sessionId: 'cs_w',
      paymentIntent: 'pi_w',
      created: T,
    });
    const opened = has.dispute({
      disputeId: 'dp_w',
      paymentIntent: 'pi_w',
      created: T + 10,
    });
    has.dispute({
      type: 'charge.dispute.closed',
      disputeId: 'dp_w',
      paymentIntent: 'pi_w',
      status: 'won',
      created: T + 20,
      listedEvent: false,
    });
    const hook = harness(d1Ledger(database));
    for (const event of [payment, opened]) await hook.deliver(event);
    expect((await viewNow()).attendees).toMatchObject([{ state: 'disputed' }]);
    await reconcile(strict(world));
    expect((await viewNow()).attendees).toMatchObject([{ state: 'paid' }]);
  });
});

describe('a real event that arrives after reconciliation, or before', () => {
  it('is a duplicate when reconciliation stored the same session, and the view does not move', async () => {
    const world = emptyWorld();
    const completed = stripeHas(world).payment({
      sessionId: 'cs_late',
      created: T,
      listedEvent: false,
    });
    await reconcile(strict(world));
    const view = await viewNow();
    const response = await harness(d1Ledger(database)).deliver(completed);
    expect(await response.text()).toBe('duplicate');
    expect(await viewNow()).toEqual(view);
  });

  it('is a duplicate when reconciliation stored the same refund state', async () => {
    const world = emptyWorld();
    const has = stripeHas(world);
    has.payment({ sessionId: 'cs_r', paymentIntent: 'pi_r', created: T });
    const refund = has.refund({
      type: 'refund.updated',
      refundId: 're_r',
      paymentIntent: 'pi_r',
      amount: 1500,
      created: T + 10,
      listedEvent: false,
    });
    await reconcile(strict(world));
    const view = await viewNow();
    const response = await harness(d1Ledger(database)).deliver(refund);
    expect(await response.text()).toBe('duplicate');
    expect(await viewNow()).toEqual(view);
  });

  it('adds a row for a refund.created of the same state but changes no answer', async () => {
    const world = emptyWorld();
    const has = stripeHas(world);
    has.payment({ sessionId: 'cs_c', paymentIntent: 'pi_c', created: T });
    const refund = has.refund({
      refundId: 're_c',
      paymentIntent: 'pi_c',
      amount: 1500,
      created: T + 10,
      listedEvent: false,
    });
    await reconcile(strict(world));
    const view = await viewNow();
    await harness(d1Ledger(database)).deliver(refund);
    expect(await viewNow()).toEqual(view);
  });

  it('is not stored again by reconciliation when the webhook delivered it first', async () => {
    const world = emptyWorld();
    const completed = stripeHas(world).payment({
      sessionId: 'cs_early',
      created: T,
      listedEvent: false,
    });
    await harness(d1Ledger(database)).deliver(completed);
    const before = await storedRows();
    const run = await reconcile(strict(world));
    expect(run.inserted).toBe(0);
    expect(await storedRows()).toEqual(before);
  });
});

describe('any part of the events delivered, then one reconciliation', () => {
  const story = (listedEvents: boolean) => {
    const world = emptyWorld();
    const has = stripeHas(world);
    const events = [
      has.payment({
        sessionId: 'cs_a',
        paymentIntent: 'pi_a',
        amount: 6500,
        created: T,
        listedEvent: listedEvents,
      }),
      has.refund({
        refundId: 're_1',
        paymentIntent: 'pi_a',
        charge: 'ch_a',
        amount: 1000,
        status: 'pending',
        created: T + 10,
        listedEvent: listedEvents,
      }),
      has.refund({
        type: 'refund.updated',
        refundId: 're_1',
        paymentIntent: 'pi_a',
        charge: 'ch_a',
        amount: 1000,
        status: 'succeeded',
        created: T + 15,
        listedEvent: listedEvents,
      }),
      has.refund({
        refundId: 're_2',
        paymentIntent: 'pi_a',
        charge: 'ch_a',
        amount: 5500,
        created: T + 20,
        listedEvent: listedEvents,
      }),
      has.payment({
        sessionId: 'cs_b',
        paymentIntent: 'pi_b',
        email: 'b@example.test',
        created: T + 30,
        listedEvent: listedEvents,
      }),
      has.dispute({
        disputeId: 'dp_b',
        paymentIntent: 'pi_b',
        created: T + 40,
        listedEvent: listedEvents,
      }),
    ];
    const snapshot = chargeRefundedEvent({
      chargeId: 'ch_a',
      paymentIntent: 'pi_a',
      amountRefunded: 6500,
      created: T + 20,
    });
    world.events.push(snapshot);
    return { world, events: [...events, snapshot] };
  };

  test.prop(
    [fc.array(fc.boolean(), { minLength: 7, maxLength: 7 }), fc.boolean()],
    { numRuns: 80 },
  )(
    'ends with the same list of who is coming as when every event was delivered',
    async (delivered, listed) => {
      const { world, events } = story(listed);
      const full = memoryLedger();
      const hookFull = harness(full);
      for (const event of events) await hookFull.deliver(event);
      const partial = memoryLedger();
      const hook = harness(partial);
      const arrived = events.filter((_, index) => delivered[index]);
      for (const event of arrived) await hook.deliver(event);
      const reader = new StrictStripe(world);
      await runReconcile({
        reader,
        ledger: partial,
        runLog: {
          append: () => Promise.resolve(),
          latest: () => Promise.resolve(null),
        },
        scope: SCOPE,
        observedAt: NOW_S,
      });
      expect(reader.violations).toEqual([]);
      expect(ledgerView(partial.rows, SCOPE)).toEqual(
        ledgerView(full.rows, SCOPE),
      );
    },
    120_000,
  );
});

describe('an append that fails in the middle of a run', () => {
  it('leaves the rest for the next run, which heals it, and never stores a fact twice', async () => {
    const world = emptyWorld();
    const has = stripeHas(world);
    for (const n of [1, 2, 3, 4]) {
      has.payment({
        sessionId: `cs_crash_${String(n)}`,
        created: T + n,
        listedEvent: false,
      });
    }
    const real = d1Ledger(database);
    let appends = 0;
    const flaky: Ledger = {
      all: () => real.all(),
      append: (row: Row) => {
        appends += 1;
        if (appends === 2) return Promise.reject(new Error('D1 went away'));
        return real.append(row);
      },
    };
    const first = await reconcile(strict(world), flaky);
    expect(first).toMatchObject({ inserted: 3, unhealed: 1 });
    expect(await storedRows()).toHaveLength(3);
    const second = await reconcile(strict(world));
    expect(second).toMatchObject({ inserted: 1, unhealed: 0 });
    const rows = await storedRows();
    expect(rows).toHaveLength(4);
    expect(new Set(rows.map((row) => row.objectKey)).size).toBe(4);
  });
});

describe('a refund that cannot be stored', () => {
  it('is reported as not healed, and the next run stores it', async () => {
    const world = emptyWorld();
    const has = stripeHas(world);
    has.payment({ sessionId: 'cs_r', paymentIntent: 'pi_r', created: T });
    has.refund({
      type: 'refund.created',
      refundId: 're_r',
      paymentIntent: 'pi_r',
      amount: 1000,
      status: 'succeeded',
      created: T + 10,
      listedEvent: false,
    });
    const real = d1Ledger(database);
    const flaky: Ledger = {
      all: () => real.all(),
      append: (row: Row) =>
        row.kind === 'refund'
          ? Promise.reject(new Error('D1 went away'))
          : real.append(row),
    };
    const first = await reconcile(strict(world), flaky);
    expect(first.unhealed).toBeGreaterThan(0);
    const second = await reconcile(strict(world));
    expect(second).toMatchObject({ unhealed: 0 });
    expect((await viewNow()).attendees).toMatchObject([
      { state: 'part_refunded', refundedAmount: 1000 },
    ]);
  });
});

describe('the window of events it asks for', () => {
  it('starts 30 days before the moment of the run', async () => {
    const world = emptyWorld();
    const reader = new StrictStripe(world);
    const asked: number[] = [];
    const events = reader.events.bind(reader);
    reader.events = (query) => {
      asked.push(query.createdGte);
      return events(query);
    };
    await reconcile(reader);
    expect(asked).toEqual([NOW_S - 30 * 24 * 60 * 60]);
  });
});

describe('a key that cannot read one list', () => {
  it.each([['events'], ['sessions'], ['refunds'], ['disputes']] as const)(
    'reports the run incomplete and not healed when %s is refused, and still heals what it can read',
    async (list) => {
      const world = emptyWorld();
      const has = stripeHas(world);
      has.payment({ sessionId: 'cs_k', paymentIntent: 'pi_k', created: T });
      has.refund({ refundId: 're_k', paymentIntent: 'pi_k', created: T + 5 });
      has.dispute({ disputeId: 'dp_k', paymentIntent: 'pi_k', created: T + 6 });
      const reader = strict(world);
      reader.denied.add(list);
      const run = await reconcile(reader);
      expect(run.complete).toBe(false);
      expect(run.unhealed).toBeGreaterThan(0);
      expect(reader.calls).toContain(list);
    },
  );

  it('refuses with the real 403 shape the key lacks the permission for', async () => {
    const reader = strict(emptyWorld());
    reader.denied.add('events');
    await expect(
      reader.events({ types: ['refund.created'], createdGte: 0, limit: 1 }),
    ).rejects.toBeInstanceOf(StripePermissionDenied);
  });
});

describe('the Stripe the tests talk to refuses what Stripe refuses', () => {
  it('answers 400 for a page of 0 or 101, and records it', async () => {
    const reader = strict(emptyWorld());
    await expect(
      reader.refunds({ createdGte: 0, limit: MAX_PAGE + 1 }),
    ).rejects.toThrow(/limit 101/);
    await expect(reader.disputes({ createdGte: 0, limit: 0 })).rejects.toThrow(
      /limit 0/,
    );
    expect(reader.violations).toHaveLength(2);
    reader.violations.length = 0;
  });

  it('answers 400 for more than 20 event types', async () => {
    const reader = strict(emptyWorld());
    await expect(
      reader.events({
        types: Array.from({ length: 21 }, (_, i) => `type.${String(i)}`),
        createdGte: 0,
        limit: 10,
      }),
    ).rejects.toThrow(/types has 21/);
    reader.violations.length = 0;
  });

  it('answers 400 for a starting_after that is no object', async () => {
    const reader = strict(emptyWorld());
    await expect(
      reader.refunds({ createdGte: 0, limit: 10, after: 're_nope' }),
    ).rejects.toThrow(/starting_after/);
    reader.violations.length = 0;
  });

  it('does not return an event older than 30 days', async () => {
    const world = emptyWorld();
    stripeHas(world).payment({
      sessionId: 'cs_old',
      created: NOW_S - EVENT_RETENTION_S - 60,
    });
    const reader = strict(world);
    const page = await reader.events({
      types: ['checkout.session.completed'],
      createdGte: 0,
      limit: 100,
    });
    expect(page.items).toEqual([]);
  });

  it('pages newest first and says whether more remain', async () => {
    const world = emptyWorld();
    for (const n of [1, 2, 3]) {
      stripeHas(world).refund({ refundId: `re_p${String(n)}`, created: T + n });
    }
    const reader = strict(world);
    const first = await reader.refunds({ createdGte: 0, limit: 2 });
    expect(first.items.map((r) => r.id)).toEqual(['re_p3', 're_p2']);
    expect(first.hasMore).toBe(true);
    const next = await reader.refunds({
      createdGte: 0,
      limit: 2,
      after: 're_p2',
    });
    expect(next.items.map((r) => r.id)).toEqual(['re_p1']);
    expect(next.hasMore).toBe(false);
  });
});

describe('what one run may spend', () => {
  const FREE_PLAN_SUBREQUESTS = 50;
  const TWO_LINKS: WorkshopScope = {
    linkIds: ['plink_early', 'plink_standard'],
    workshop: SCOPE.workshop,
  };

  function counted(reader: StrictStripe, ledger: Ledger, runLog: RunLog) {
    const d1: string[] = [];
    return {
      d1,
      reader,
      ledger: {
        all: () => (d1.push('all'), ledger.all()),
        append: (row: Row) => (d1.push('append'), ledger.append(row)),
      } satisfies Ledger,
      runLog: {
        append: (run: Run) => (d1.push('run-log'), runLog.append(run)),
        latest: () => runLog.latest(),
      } satisfies RunLog,
    };
  }

  it('stays inside the free plan with the table that sets it', () => {
    expect(BUDGET).toEqual({
      stripeCalls: 20,
      d1Queries: 24,
      pagesPerList: 3,
      inserts: 20,
    });
    expect(BUDGET.inserts + 2).toBeLessThanOrEqual(BUDGET.d1Queries);
    expect(BUDGET.stripeCalls + BUDGET.d1Queries).toBeLessThan(
      FREE_PLAN_SUBREQUESTS,
    );
  });

  it('with every list past its page cap and far more missing rows than inserts, stays under 50 and says what it left', async () => {
    const world = emptyWorld();
    const has = stripeHas(world);
    const over = BUDGET.pagesPerList * MAX_PAGE + 5;
    for (const link of ['plink_early', 'plink_standard']) {
      for (let n = 0; n < over; n += 1) {
        has.payment({
          sessionId: `cs_${link}_${String(n)}`,
          paymentLink: link,
          created: T + n,
        });
      }
    }
    for (let n = 0; n < over; n += 1) {
      has.refund({ refundId: `re_${String(n)}`, created: T + n });
      has.dispute({ disputeId: `dp_${String(n)}`, created: T + n });
    }
    const reader = strict(world);
    const spy = counted(reader, d1Ledger(database), d1RunLog(database));
    const run = await runReconcile({
      reader,
      ledger: spy.ledger,
      runLog: spy.runLog,
      scope: TWO_LINKS,
      observedAt: NOW_S,
    });
    expect(reader.calls.length).toBeLessThanOrEqual(BUDGET.stripeCalls);
    expect(spy.d1.length).toBeLessThanOrEqual(BUDGET.d1Queries);
    expect(reader.calls.length + spy.d1.length).toBeLessThan(
      FREE_PLAN_SUBREQUESTS,
    );
    expect(run.inserted).toBe(BUDGET.inserts);
    expect(run.complete).toBe(false);
    expect(run.unhealed).toBeGreaterThan(BUDGET.inserts);
    expect(run.stripeCalls).toBe(reader.calls.length);
  });

  it.each([0, 25, 49, 50])(
    'for %s buyers whose events the webhook missed, stays under 50 and heals them over as many runs as it takes',
    async (buyers) => {
      const world = emptyWorld();
      const has = stripeHas(world);
      for (let n = 0; n < buyers; n += 1) {
        has.payment({ sessionId: `cs_buyer_${String(n)}`, created: T + n });
      }
      const reader = strict(world);
      let runs = 0;
      let last: Run | undefined;
      while (last === undefined || last.unhealed > 0) {
        const spy = counted(reader, d1Ledger(database), d1RunLog(database));
        const before = reader.calls.length;
        last = await runReconcile({
          reader,
          ledger: spy.ledger,
          runLog: spy.runLog,
          scope: SCOPE,
          observedAt: NOW_S,
        });
        runs += 1;
        expect(reader.calls.length - before + spy.d1.length).toBeLessThan(
          FREE_PLAN_SUBREQUESTS,
        );
        expect(runs).toBeLessThan(10);
      }
      expect(runs).toBe(Math.max(1, Math.ceil(buyers / BUDGET.inserts)));
      expect(last).toMatchObject({
        stripePlaces: buyers,
        recordPlaces: buyers,
        unhealed: 0,
        complete: true,
      });
    },
  );

  it('makes no write and reads the ledger once when the record is already whole', async () => {
    const world = emptyWorld();
    const has = stripeHas(world);
    const hook = harness(d1Ledger(database));
    for (const event of [
      has.payment({
        sessionId: 'cs_whole',
        paymentIntent: 'pi_whole',
        created: T,
      }),
      has.refund({
        refundId: 're_whole',
        paymentIntent: 'pi_whole',
        created: T + 5,
      }),
      has.dispute({
        disputeId: 'dp_whole',
        paymentIntent: 'pi_whole',
        created: T + 6,
      }),
    ]) {
      await hook.deliver(event);
    }
    const reader = strict(world);
    const spy = counted(reader, d1Ledger(database), d1RunLog(database));
    await runReconcile({
      reader,
      ledger: spy.ledger,
      runLog: spy.runLog,
      scope: SCOPE,
      observedAt: NOW_S,
    });
    expect(spy.d1).toEqual(['all', 'run-log']);
  });

  it('reads no list past its page cap, and says the facts left over are not healed', async () => {
    const world = emptyWorld();
    const over = BUDGET.pagesPerList * MAX_PAGE + 5;
    for (let n = 0; n < over; n += 1) {
      stripeHas(world).refund({
        refundId: `re_big_${String(n)}`,
        created: T + n,
      });
    }
    stripeHas(world).payment({ sessionId: 'cs_one', created: T });
    const reader = strict(world);
    const run = await reconcile(reader);
    const calls = (list: string) =>
      reader.calls.filter((name) => name === list).length;
    expect(calls('refunds')).toBe(BUDGET.pagesPerList);
    expect(run).toMatchObject({ complete: false, inserted: BUDGET.inserts });
    expect(run.unhealed).toBeGreaterThanOrEqual(BUDGET.inserts);
  });

  it('counts a refund it could not store yet as not healed, though no place is missing', async () => {
    const world = emptyWorld();
    stripeHas(world).payment({ sessionId: 'cs_p', created: T });
    for (let n = 0; n < BUDGET.inserts + 3; n += 1) {
      stripeHas(world).refund({
        refundId: `re_extra_${String(n)}`,
        created: T + 1 + n,
        listedEvent: false,
      });
    }
    const first = await reconcile(strict(world));
    expect(first).toMatchObject({ complete: true, recordPlaces: 1 });
    expect(first.unhealed).toBe(4);
    const second = await reconcile(strict(world));
    expect(second).toMatchObject({ inserted: 4, unhealed: 0 });
  });

  it('counts the calls the invocation made before the run against the same limit', async () => {
    const run = await runReconcile({
      reader: strict(emptyWorld()),
      ledger: d1Ledger(database),
      runLog: d1RunLog(database),
      scope: SCOPE,
      observedAt: NOW_S,
      baseCalls: 2,
    });
    expect(run.stripeCalls).toBe(2 + 2);
  });
});

describe('what a place is, by Stripe and by the record', () => {
  it('counts only sessions of the workshop links, and never an outside one', async () => {
    const world = emptyWorld();
    const has = stripeHas(world);
    has.payment({ sessionId: 'cs_in', created: T });
    has.payment({
      sessionId: 'cs_lesson',
      paymentLink: 'plink_lesson',
      workshop: null,
      created: T,
    });
    const run = await reconcile(strict(world));
    expect(run).toMatchObject({ stripePlaces: 1, recordPlaces: 1 });
  });
});
