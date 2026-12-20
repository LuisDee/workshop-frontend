import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Run } from '../../src/record/run-log';
import {
  blockNetwork,
  d1RunLog,
  openDatabase,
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

const run = (overrides: Partial<Run> = {}): Run => ({
  ranAt: 1_800_000_000,
  complete: true,
  stripePlaces: 4,
  recordPlaces: 4,
  inserted: 0,
  unhealed: 0,
  stripeCalls: 6,
  ...overrides,
});

describe('the reconciliation run log', () => {
  it('says nothing has run before the first run', async () => {
    expect(await d1RunLog(database).latest()).toBeNull();
  });

  it('reads back the newest run exactly as it was written', async () => {
    const log = d1RunLog(database);
    await log.append(run({ ranAt: 100, inserted: 2 }));
    await log.append(run({ ranAt: 200, complete: false, unhealed: 3 }));
    expect(await log.latest()).toEqual(
      run({ ranAt: 200, complete: false, unhealed: 3 }),
    );
  });

  it('keeps a run that changed nothing, so a run on time is visible', async () => {
    const log = d1RunLog(database);
    await log.append(run());
    await log.append(run({ ranAt: 1_800_001_800 }));
    const { n } = (await database.db
      .prepare('SELECT count(*) AS n FROM reconcile_runs')
      .first<{ n: number }>()) ?? { n: -1 };
    expect(n).toBe(2);
  });

  it('refuses to change or remove a logged run', async () => {
    await d1RunLog(database).append(run());
    await expect(
      database.db.prepare('UPDATE reconcile_runs SET unhealed = 0').run(),
    ).rejects.toThrow(/append-only/);
    await expect(
      database.db.prepare('DELETE FROM reconcile_runs').run(),
    ).rejects.toThrow(/append-only/);
    expect(await d1RunLog(database).latest()).toEqual(run());
  });

  it('refuses a run that is neither complete nor incomplete', async () => {
    await expect(
      database.db
        .prepare(
          'INSERT INTO reconcile_runs (ran_at, complete, stripe_places, record_places, inserted, unhealed, stripe_calls) VALUES (1, 2, 0, 0, 0, 0, 0)',
        )
        .run(),
    ).rejects.toThrow();
  });
});
