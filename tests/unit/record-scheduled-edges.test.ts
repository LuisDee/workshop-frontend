import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { LedgerFailure, recordEvent } from '../../src/record/ingest';
import { runReconcileFromEnv } from '../../src/record/scheduled';
import type { Ledger } from '../../src/record/ledger';
import type { ReadGateway } from '../../src/stripe/gateway';
import { fakeKey } from './fake-keys';
import {
  NOW_MS,
  NOW_S,
  SCOPE,
  blockNetwork,
  d1RunLog,
  memoryLedger,
  openDatabase,
  sessionEvent,
  type TestDatabase,
} from './support/record';
import { StrictStripe, emptyWorld } from './support/stripe-reader';

const KEY = fakeKey('sk_test_', 'scheduledEdges00000001');
const ACCOUNT = 'acct_1Uot77PUNjop5cR2';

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

const refusing = (name: string) => () =>
  Promise.reject(new Error(`${name} is not read`));

const gatewayWith = (changes: Partial<ReadGateway>): ReadGateway => ({
  account: () => Promise.resolve({ id: ACCOUNT }),
  listLinks: () => Promise.resolve([]),
  getProduct: refusing('getProduct'),
  listPrices: refusing('listPrices'),
  getCoupon: refusing('getCoupon'),
  listActivePromoCodes: refusing('listActivePromoCodes'),
  listProducts: refusing('listProducts'),
  listCoupons: refusing('listCoupons'),
  accountChecks: refusing('accountChecks'),
  listPromoCodes: refusing('listPromoCodes'),
  getLinkAtCheckout: refusing('getLinkAtCheckout'),
  ...changes,
});

const start = (
  changes: Record<string, string | undefined>,
  overrides: Parameters<typeof runReconcileFromEnv>[2],
) => runReconcileFromEnv(env(changes), NOW_MS, overrides);

describe('when the scheduled reconcile cannot start', () => {
  it('logs one not-started line with a reason and writes the failed run, on a key the guard refuses', async () => {
    const lines: Record<string, unknown>[] = [];
    await expect(
      start(
        { STRIPE_SECRET_KEY: undefined },
        {
          workshopKeys: [SCOPE.workshop],
          makeGateway: () => gatewayWith({}),
          makeReader: () => new StrictStripe(emptyWorld()),
          log: (line) => lines.push(line),
        },
      ),
    ).rejects.toThrow(/did not start/);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      event: 'reconcile',
      outcome: 'not-started',
    });
    expect(typeof lines[0]?.reason).toBe('string');
    expect((lines[0]?.reason as string).length).toBeGreaterThan(0);
  });

  it('writes the log line to the console as JSON when no logger is given', async () => {
    const spy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    try {
      await expect(
        start(
          { STRIPE_SECRET_KEY: undefined },
          { workshopKeys: [SCOPE.workshop] },
        ),
      ).rejects.toThrow(/did not start/);
      expect(spy).toHaveBeenCalledTimes(1);
      const line = JSON.parse(String(spy.mock.calls[0]?.[0])) as unknown;
      expect(line).toMatchObject({
        event: 'reconcile',
        outcome: 'not-started',
      });
    } finally {
      spy.mockRestore();
    }
  });

  it('refuses an empty content folder, reads nothing from Stripe and writes the failed run', async () => {
    const calls: string[] = [];
    await expect(
      start(
        {},
        {
          workshopKeys: [],
          makeGateway: () => {
            calls.push('gateway');
            return gatewayWith({});
          },
          makeReader: () => new StrictStripe(emptyWorld()),
          log: () => undefined,
        },
      ),
    ).rejects.toThrow(/one workshop.*found 0/);
    expect(calls).toEqual([]);
    expect(await d1RunLog(database).latest()).toMatchObject({
      complete: false,
      unhealed: 1,
      ranAt: NOW_S,
      stripeCalls: 0,
    });
  });

  it('refuses a content folder with two workshops and says how many', async () => {
    await expect(
      start(
        {},
        {
          workshopKeys: ['a', 'b'],
          makeGateway: () => gatewayWith({}),
          makeReader: () => new StrictStripe(emptyWorld()),
          log: () => undefined,
        },
      ),
    ).rejects.toThrow(/found 2/);
  });

  it('carries the reason when the account check itself throws, counts the call, and writes the failed run', async () => {
    await expect(
      start(
        {},
        {
          workshopKeys: [SCOPE.workshop],
          makeGateway: () =>
            gatewayWith({
              account: () => Promise.reject(new Error('network down')),
            }),
          makeReader: () => new StrictStripe(emptyWorld()),
          log: () => undefined,
        },
      ),
    ).rejects.toThrow(/network down/);
    expect(await d1RunLog(database).latest()).toMatchObject({
      complete: false,
      unhealed: 1,
      stripeCalls: 1,
    });
  });

  it('does start for exactly one workshop', async () => {
    const run = await start(
      {},
      {
        workshopKeys: [SCOPE.workshop],
        makeGateway: () => gatewayWith({}),
        makeReader: () => new StrictStripe(emptyWorld()),
        log: () => undefined,
      },
    );
    expect(run.complete).toBe(true);
  });
});

describe('the single path into the ledger', () => {
  it('inserts a paid session once and reports a repeat as a duplicate', async () => {
    const ledger = memoryLedger();
    const event = sessionEvent();
    expect(await recordEvent(ledger, event, NOW_S)).toBe('inserted');
    expect(await recordEvent(ledger, event, NOW_S)).toBe('duplicate');
    expect(ledger.rows).toHaveLength(1);
  });

  it('turns a ledger that throws into a LedgerFailure that keeps the cause', async () => {
    const cause = new Error('d1 unavailable');
    const failing: Ledger = {
      append: () => Promise.reject(cause),
      all: () => Promise.resolve([]),
    };
    const failure = await recordEvent(failing, sessionEvent(), NOW_S).catch(
      (error: unknown) => error,
    );
    expect(failure).toBeInstanceOf(LedgerFailure);
    expect((failure as LedgerFailure).name).toBe('LedgerFailure');
    expect((failure as LedgerFailure).message).toMatch(/ledger/);
    expect((failure as LedgerFailure).cause).toBe(cause);
  });
});
