import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import config from '../../cloudflare.config';
import { RECONCILE_PERIOD_SECONDS } from '../../src/record/status';
import { RECONCILE_CRON } from '../../src/record/cron';
import { runReconcileFromEnv } from '../../src/record/scheduled';
import { BUDGET } from '../../src/record/reconcile';
import type { ReadGateway } from '../../src/stripe/gateway';
import type { ObservedLink } from '../../src/stripe/model';
import { fakeKey } from './fake-keys';
import {
  NOW_MS,
  NOW_S,
  SCOPE,
  blockNetwork,
  d1Ledger,
  d1RunLog,
  openDatabase,
  viewIn,
  type TestDatabase,
} from './support/record';
import { StrictStripe, emptyWorld, stripeHas } from './support/stripe-reader';

vi.mock('@astrojs/cloudflare/handler', () => ({
  handle: () => new Response('page'),
}));

const KEY = fakeKey('sk_test_', 'scheduledReconcile0001');
const ACCOUNT = 'acct_1Uot77PUNjop5cR2';

const link = (id: string, workshop: string) =>
  ({ id, metadata: { workshop } }) as unknown as ObservedLink;

function gateway(
  links: readonly ObservedLink[],
  account = ACCOUNT,
): ReadGateway & { calls: string[] } {
  const calls: string[] = [];
  const refuse = (name: string) => () => {
    calls.push(name);
    return Promise.reject(new Error(`${name} is not read by reconciliation`));
  };
  return {
    calls,
    account: () => {
      calls.push('account');
      return Promise.resolve({ id: account });
    },
    listLinks: () => {
      calls.push('listLinks');
      return Promise.resolve([...links]);
    },
    getProduct: refuse('getProduct'),
    listPrices: refuse('listPrices'),
    getCoupon: refuse('getCoupon'),
    listActivePromoCodes: refuse('listActivePromoCodes'),
    listProducts: refuse('listProducts'),
    listCoupons: refuse('listCoupons'),
    accountChecks: refuse('accountChecks'),
    listPromoCodes: refuse('listPromoCodes'),
    getLinkAtCheckout: refuse('getLinkAtCheckout'),
  };
}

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

const env = (changes: Record<string, string | undefined> = {}) => ({
  DB: database.db,
  APP_ENV: 'development',
  STRIPE_ACCOUNT_ID: ACCOUNT,
  STRIPE_SECRET_KEY: KEY,
  ...changes,
});

const quiet = () => undefined;

describe('the scheduled entry the Worker calls', () => {
  it('fires at :11 and :41, once per period, never on the minute tick', () => {
    expect(RECONCILE_CRON).toBe('11,41 * * * *');
    const minutes = RECONCILE_CRON.split(' ')[0]?.split(',').map(Number) ?? [];
    expect((minutes[1] ?? 0) - (minutes[0] ?? 0)).toBe(
      RECONCILE_PERIOD_SECONDS / 60,
    );
  });

  it('reads the workshop links, heals the record and logs the run, inside the call budget', async () => {
    const world = emptyWorld();
    stripeHas(world).payment({
      sessionId: 'cs_sched',
      created: NOW_S - 600,
    });
    const reader = new StrictStripe(world);
    const stripe = gateway([
      link('plink_early', SCOPE.workshop),
      link('plink_other', 'some-other-workshop'),
    ]);
    const run = await runReconcileFromEnv(env(), NOW_MS, {
      workshopKeys: [SCOPE.workshop],
      makeGateway: () => stripe,
      makeReader: () => reader,
      log: quiet,
    });
    expect(run).toMatchObject({
      ranAt: NOW_S,
      inserted: 1,
      unhealed: 0,
      complete: true,
      stripePlaces: 1,
      recordPlaces: 1,
    });
    expect(stripe.calls).toEqual(['account', 'listLinks']);
    expect(reader.calls.filter((c) => c === 'sessions')).toHaveLength(1);
    expect(run.stripeCalls).toBe(2 + reader.calls.length);
    expect(run.stripeCalls).toBeLessThanOrEqual(BUDGET.stripeCalls);
    expect(viewIn(await d1Ledger(database).all()).attendees).toHaveLength(1);
    expect(await d1RunLog(database).latest()).toEqual(run);
  });

  it('reads the sessions of the test link, so a free and a paid test-link booking both reach the record', async () => {
    const world = emptyWorld();
    const has = stripeHas(world);
    has.payment({
      sessionId: 'cs_test_paid',
      created: NOW_S - 600,
      paymentLink: 'plink_test',
      listedEvent: false,
    });
    has.payment({
      sessionId: 'cs_test_free',
      created: NOW_S - 500,
      paymentLink: 'plink_test',
      paymentStatus: 'no_payment_required',
      paymentIntent: null,
      amount: 0,
      listedEvent: false,
    });
    const stripe = gateway([
      link('plink_early', SCOPE.workshop),
      {
        ...link('plink_test', SCOPE.workshop),
        metadata: { workshop: SCOPE.workshop, test_booking: 'true' },
      },
    ]);
    const reader = new StrictStripe(world);
    const run = await runReconcileFromEnv(env(), NOW_MS, {
      workshopKeys: [SCOPE.workshop],
      makeGateway: () => stripe,
      makeReader: () => reader,
      log: quiet,
    });
    expect(run).toMatchObject({ inserted: 2, unhealed: 0, complete: true });
    const view = viewIn(await d1Ledger(database).all());
    expect(view.attendees.map((a) => a.sessionId)).toEqual(['cs_test_paid']);
    expect(view.testBookings.map((b) => b.sessionId)).toEqual(['cs_test_free']);
  });

  it('answers every cron the deployed config registers, through the Worker', async () => {
    const { default: worker } = await import('../../src/worker');
    const deployed = config({ isPreview: false, mode: 'production' }).worker;
    const bound = deployed.env.RECONCILE_CRON as { value: string };
    const schedules = deployed.triggers.map((trigger) => trigger.schedule);
    expect(schedules).toContain(bound.value);
    const withCron = {
      ...env({ STRIPE_SECRET_KEY: undefined }),
      RECONCILE_CRON: bound.value,
    };
    for (const cron of schedules) {
      const outcome = await worker
        .scheduled({ cron, scheduledTime: NOW_MS }, withCron as never)
        .then(
          () => 'ran',
          (error: unknown) => (error as Error).message,
        );
      expect(outcome).not.toMatch(/RECONCILE_CRON|neither the reconcile cron/);
    }
    await expect(
      worker.scheduled(
        { cron: bound.value, scheduledTime: NOW_MS },
        withCron as never,
      ),
    ).rejects.toThrow(/did not start/);
    expect(await d1RunLog(database).latest()).toMatchObject({
      complete: false,
    });
  });

  it('sends the link lookup and the record lists to the same Stripe address', async () => {
    const hosts: Record<string, string | undefined> = {};
    const reader = new StrictStripe(emptyWorld());
    await runReconcileFromEnv(
      env({ STRIPE_API_HOST: '127.0.0.1:12111' }),
      NOW_MS,
      {
        workshopKeys: [SCOPE.workshop],
        makeGateway: (_key, apiHost) => {
          hosts.lookup = apiHost;
          return gateway([link('plink_early', SCOPE.workshop)]);
        },
        makeReader: (_key, apiHost) => {
          hosts.lists = apiHost;
          return reader;
        },
        log: quiet,
      },
    );
    expect(hosts).toEqual({
      lookup: '127.0.0.1:12111',
      lists: '127.0.0.1:12111',
    });
  });

  it('takes the workshop label from the content folder when none is passed', async () => {
    const dir = path.join(import.meta.dirname, '../../src/content/workshops');
    const files = readdirSync(dir).filter((name) => name.endsWith('.json'));
    const label = (
      JSON.parse(readFileSync(path.join(dir, files[0] ?? '')).toString()) as {
        stripeLookupKey: string;
      }
    ).stripeLookupKey;
    const reader = new StrictStripe(emptyWorld());
    const run = await runReconcileFromEnv(env(), NOW_MS, {
      makeGateway: () => gateway([link('plink_real', label)]),
      makeReader: () => reader,
      log: quiet,
    });
    expect(run.complete).toBe(true);
    expect(reader.calls).toContain('sessions');
  });

  it.each([
    [
      'a live key outside production',
      { STRIPE_SECRET_KEY: fakeKey('sk_live_', 'scheduledReconcile0002') },
    ],
    ['no key at all', { STRIPE_SECRET_KEY: undefined }],
  ])(
    'does not start with %s, reads nothing, and the status shows drift',
    async (_name, changes) => {
      const reader = new StrictStripe(emptyWorld());
      const stripe = gateway([]);
      const failure = await runReconcileFromEnv(env(changes), NOW_MS, {
        workshopKeys: [SCOPE.workshop],
        makeGateway: () => stripe,
        makeReader: () => reader,
        log: quiet,
      }).catch((error: unknown) => error as Error);
      expect(failure).toBeInstanceOf(Error);
      expect((failure as Error).message).toMatch(/did not start/);
      expect((failure as Error).message).not.toContain('scheduledReconcile');
      expect(stripe.calls).toEqual([]);
      expect(reader.calls).toEqual([]);
      expect(await d1RunLog(database).latest()).toMatchObject({
        complete: false,
        unhealed: 1,
        ranAt: NOW_S,
      });
    },
  );

  it('does not start when the key belongs to another account', async () => {
    const reader = new StrictStripe(emptyWorld());
    await expect(
      runReconcileFromEnv(env(), NOW_MS, {
        workshopKeys: [SCOPE.workshop],
        makeGateway: () => gateway([], 'acct_someone_else'),
        makeReader: () => reader,
        log: quiet,
      }),
    ).rejects.toThrow(/pinned/);
    expect(reader.calls).toEqual([]);
    expect(await d1RunLog(database).latest()).toMatchObject({ unhealed: 1 });
  });

  it('does not start when it cannot list the links, and a second run does not log twice for one failure', async () => {
    const failing = gateway([]);
    failing.listLinks = () => Promise.reject(new Error(`boom ${KEY}`));
    const failure = await runReconcileFromEnv(env(), NOW_MS, {
      workshopKeys: [SCOPE.workshop],
      makeGateway: () => failing,
      makeReader: () => new StrictStripe(emptyWorld()),
      log: quiet,
    }).catch((error: unknown) => error as Error);
    expect((failure as Error).message).not.toContain(KEY);
    const { n } = (await database.db
      .prepare('SELECT count(*) AS n FROM reconcile_runs')
      .first<{ n: number }>()) ?? { n: -1 };
    expect(n).toBe(1);
  });

  it('refuses to guess which workshop when the content folder holds two', async () => {
    await expect(
      runReconcileFromEnv(env(), NOW_MS, {
        workshopKeys: ['a', 'b'],
        makeGateway: () => gateway([]),
        makeReader: () => new StrictStripe(emptyWorld()),
        log: quiet,
      }),
    ).rejects.toThrow(/one workshop/);
  });
});
