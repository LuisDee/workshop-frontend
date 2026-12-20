import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createStatusHandler } from '../../src/record/status-handler';
import {
  RECONCILE_GRACE_SECONDS,
  RECONCILE_PERIOD_SECONDS,
  STATUS_KEYS,
  STALE_AFTER_SECONDS,
  judge,
} from '../../src/record/status';
import { BUDGET, runReconcile } from '../../src/record/reconcile';
import type { Run } from '../../src/record/run-log';
import {
  NOW_S,
  SCOPE,
  blockNetwork,
  d1Ledger,
  d1RunLog,
  harness,
  openDatabase,
  sessionEvent,
  type TestDatabase,
} from './support/record';
import { StrictStripe, emptyWorld, stripeHas } from './support/stripe-reader';

const NOW = 1_800_000_000;
const run = (changes: Partial<Run> = {}): Run => ({
  ranAt: NOW - 60,
  complete: true,
  stripePlaces: 3,
  recordPlaces: 3,
  inserted: 0,
  unhealed: 0,
  stripeCalls: 5,
  ...changes,
});

describe('the judgement of the record', () => {
  it('says never_ran before any run, with no number to read', () => {
    expect(judge({ latest: null, now: NOW })).toEqual({
      state: 'never_ran',
      serverNow: NOW,
      lastRunAt: null,
      ageSeconds: null,
      stripePlaces: null,
      recordPlaces: null,
      unhealed: null,
      complete: null,
      emailsPending: null,
      emailsFailed: null,
    });
  });

  it('says ok for a recent complete run that healed everything and counts equal', () => {
    expect(judge({ latest: run(), now: NOW })).toEqual({
      state: 'ok',
      serverNow: NOW,
      lastRunAt: NOW - 60,
      ageSeconds: 60,
      stripePlaces: 3,
      recordPlaces: 3,
      unhealed: 0,
      complete: true,
      emailsPending: null,
      emailsFailed: null,
    });
  });

  it('carries the email counts and leaves the state alone, however many emails are stuck', () => {
    const emails = { pending: 3, failed: 2 };
    expect(judge({ latest: run(), now: NOW, emails })).toMatchObject({
      state: 'ok',
      emailsPending: 3,
      emailsFailed: 2,
    });
    expect(judge({ latest: null, now: NOW, emails })).toMatchObject({
      state: 'never_ran',
      emailsPending: 3,
      emailsFailed: 2,
    });
    expect(
      judge({ latest: run({ unhealed: 1 }), now: NOW, emails }).state,
    ).toBe('drift');
  });

  it('is ok at the last second it may be old and stale one second later', () => {
    expect(STALE_AFTER_SECONDS).toBe(
      2 * RECONCILE_PERIOD_SECONDS + RECONCILE_GRACE_SECONDS,
    );
    const at = (age: number) =>
      judge({ latest: run({ ranAt: NOW - age }), now: NOW }).state;
    expect(at(STALE_AFTER_SECONDS)).toBe('ok');
    expect(at(STALE_AFTER_SECONDS + 1)).toBe('stale');
  });

  it.each([
    ['facts left unhealed', { unhealed: 1 }],
    ['a list not read to its end', { complete: false }],
    ['fewer places in the record than in Stripe', { recordPlaces: 2 }],
    ['more places in the record than in Stripe', { stripePlaces: 2 }],
  ])('says drift for %s', (_name, changes) => {
    expect(judge({ latest: run(changes), now: NOW }).state).toBe('drift');
  });

  it('says stale, not drift, for an old run that also drifted', () => {
    expect(
      judge({
        latest: run({ ranAt: NOW - STALE_AFTER_SECONDS - 1, unhealed: 4 }),
        now: NOW,
      }).state,
    ).toBe('stale');
  });
});

describe('the status route', () => {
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

  const ask = (method = 'GET', now = NOW_S + 30) =>
    createStatusHandler({
      runLog: d1RunLog(database),
      now: () => now,
      log: () => undefined,
    })(new Request('https://example.test/api/record/status', { method }));

  it('answers 200 never_ran before any run, and is never cached', async () => {
    const response = await ask();
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toMatchObject({ state: 'never_ran' });
  });

  it('answers with exactly the allowed keys', async () => {
    await d1RunLog(database).append(run({ ranAt: NOW_S }));
    const body = (await (await ask()).json()) as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual([...STATUS_KEYS].sort());
    expect(body).toMatchObject({ state: 'ok', ageSeconds: 30 });
  });

  it('leaks no name, email, handle, id or amount from a record full of buyers', async () => {
    const world = emptyWorld();
    const has = stripeHas(world);
    const hook = harness(d1Ledger(database));
    const buyers = [
      ['Ana Dancer', 'ana@example.test', '@ana.dances'],
      ['Bo Mambo', 'bo@example.test', '@bo.mambo'],
    ] as const;
    for (const [index, [name, email, instagram]] of buyers.entries()) {
      await hook.deliver(
        has.payment({
          sessionId: `cs_leak_${String(index)}`,
          name,
          email,
          instagram,
          amount: 6543,
          created: NOW_S - 100,
        }),
      );
    }
    await runReconcile({
      reader: new StrictStripe(world),
      ledger: d1Ledger(database),
      runLog: d1RunLog(database),
      scope: SCOPE,
      observedAt: NOW_S,
    });
    const text = await (await ask()).text();
    for (const secret of [
      'Ana',
      'Bo ',
      'example.test',
      '@',
      'cs_leak',
      'pi_',
      '6543',
      'plink',
    ]) {
      expect(text).not.toContain(secret);
    }
    expect(JSON.parse(text)).toMatchObject({
      state: 'ok',
      stripePlaces: 2,
      recordPlaces: 2,
    });
  });

  it('answers with the email counts, and nothing that names a buyer or an email', async () => {
    const hook = harness(d1Ledger(database));
    await hook.deliver(
      sessionEvent({
        sessionId: 'cs_mail_1',
        name: 'Ana Dancer',
        email: 'ana@example.test',
        instagram: '@ana.dances',
      }),
    );
    await d1RunLog(database).append(run({ ranAt: NOW_S }));
    const response = await createStatusHandler({
      runLog: d1RunLog(database),
      now: () => NOW_S + 30,
      emails: () => Promise.resolve({ pending: 1, failed: 0 }),
      log: () => undefined,
    })(new Request('https://example.test/api/record/status'));
    const text = await response.text();
    expect(JSON.parse(text)).toMatchObject({
      state: 'ok',
      emailsPending: 1,
      emailsFailed: 0,
    });
    for (const leak of ['Ana', 'example.test', '@', 'cs_mail', 'pi_']) {
      expect(text).not.toContain(leak);
    }
  });

  it('says null for both counts when email is off, and when the counts cannot be read, and still answers 200', async () => {
    await d1RunLog(database).append(run({ ranAt: NOW_S }));
    const lines: Record<string, unknown>[] = [];
    const answer = async (emails?: () => Promise<never>) =>
      createStatusHandler({
        runLog: d1RunLog(database),
        now: () => NOW_S + 30,
        ...(emails === undefined ? {} : { emails }),
        log: (line) => lines.push(line),
      })(new Request('https://example.test/api/record/status'));
    const off = await answer();
    expect(await off.json()).toMatchObject({
      state: 'ok',
      emailsPending: null,
      emailsFailed: null,
    });
    const broken = await answer(() =>
      Promise.reject(
        new Error('no such table: email_log for ana@example.test'),
      ),
    );
    expect(broken.status).toBe(200);
    const text = await broken.text();
    expect(JSON.parse(text)).toMatchObject({
      state: 'ok',
      emailsPending: null,
      emailsFailed: null,
    });
    expect(JSON.stringify(lines)).not.toContain('ana@');
    expect(lines).toMatchObject([{ outcome: 'emails-unreadable' }]);
  });

  it('answers 500 when the run log cannot be read', async () => {
    const response = await createStatusHandler({
      runLog: {
        append: () => Promise.resolve(),
        latest: () => Promise.reject(new Error('D1 is down')),
      },
      now: () => NOW,
      log: () => undefined,
    })(new Request('https://example.test/api/record/status'));
    expect(response.status).toBe(500);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.text()).not.toContain('D1');
  });

  it('logs the reason when the database binding is missing, and keeps the public answer', async () => {
    const lines: Record<string, unknown>[] = [];
    const response = await createStatusHandler({
      runLog: {
        append: () => Promise.resolve(),
        latest: () =>
          Promise.reject(
            new TypeError(
              "Cannot read properties of undefined (reading 'prepare') for sk_live_abc123 ana@example.test",
            ),
          ),
      },
      now: () => NOW,
      log: (line) => lines.push(line),
    })(new Request('https://example.test/api/record/status'));
    expect(response.status).toBe(500);
    expect(await response.text()).toBe('{"state":"unreadable"}');
    const logged = JSON.stringify(lines);
    expect(lines[0]).toMatchObject({
      event: 'record-status',
      outcome: 'unreadable',
      reason: { name: 'TypeError' },
    });
    expect(logged).toContain("reading 'prepare'");
    expect(logged).not.toContain('sk_live');
    expect(logged).not.toContain('ana@');
  });

  it('refuses a method other than GET', async () => {
    expect((await ask('POST')).status).toBe(405);
  });

  it('says drift after a run that could not read every list to its end', async () => {
    const world = emptyWorld();
    const over = BUDGET.pagesPerList * 100 + 5;
    for (let n = 0; n < over; n += 1) {
      stripeHas(world).refund({
        refundId: `re_t${String(n)}`,
        created: NOW_S - 500 + n,
      });
    }
    stripeHas(world).payment({ sessionId: 'cs_t', created: NOW_S - 600 });
    await runReconcile({
      reader: new StrictStripe(world),
      ledger: d1Ledger(database),
      runLog: d1RunLog(database),
      scope: SCOPE,
      observedAt: NOW_S,
    });
    const body = (await (await ask()).json()) as {
      state: string;
      complete: boolean;
      unhealed: number;
    };
    expect(body).toMatchObject({ state: 'drift', complete: false });
    expect(body.unhealed).toBeGreaterThan(0);
  });

  it('says ok after a run that found nothing to fill, and stale when runs stop', async () => {
    await runReconcile({
      reader: new StrictStripe(emptyWorld()),
      ledger: d1Ledger(database),
      runLog: d1RunLog(database),
      scope: SCOPE,
      observedAt: NOW_S,
    });
    expect(await (await ask('GET', NOW_S + 60)).json()).toMatchObject({
      state: 'ok',
    });
    expect(
      await (await ask('GET', NOW_S + STALE_AFTER_SECONDS + 1)).json(),
    ).toMatchObject({ state: 'stale' });
  });
});
