import { z } from 'astro/zod';
import type { D1Like } from './d1-ledger';
import type { Run, RunLog } from './run-log';

const count = z.number().int().nonnegative();

const stored = z.object({
  ran_at: count,
  complete: z.union([z.literal(0), z.literal(1)]),
  stripe_places: count,
  record_places: count,
  inserted: count,
  unhealed: count,
  stripe_calls: count,
});

const INSERT_SQL = `INSERT INTO reconcile_runs
  (ran_at, complete, stripe_places, record_places, inserted, unhealed, stripe_calls)
VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`;

const LATEST_SQL = `SELECT ran_at, complete, stripe_places, record_places, inserted, unhealed, stripe_calls
FROM reconcile_runs ORDER BY id DESC LIMIT 1`;

export function createD1RunLog(db: D1Like): RunLog {
  return {
    async append(run: Run): Promise<void> {
      await db
        .prepare(INSERT_SQL)
        .bind(
          run.ranAt,
          run.complete ? 1 : 0,
          run.stripePlaces,
          run.recordPlaces,
          run.inserted,
          run.unhealed,
          run.stripeCalls,
        )
        .run();
    },
    async latest(): Promise<Run | null> {
      const { results } = await db.prepare(LATEST_SQL).all();
      const record = results[0];
      if (record === undefined) return null;
      const row = stored.parse(record);
      return {
        ranAt: row.ran_at,
        complete: row.complete === 1,
        stripePlaces: row.stripe_places,
        recordPlaces: row.record_places,
        inserted: row.inserted,
        unhealed: row.unhealed,
        stripeCalls: row.stripe_calls,
      };
    },
  };
}
