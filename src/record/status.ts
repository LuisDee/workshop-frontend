import { z } from 'astro/zod';
import type { Run } from './run-log';

/** The reconciliation runs at :11 and :41, so every 30 minutes. */
export const RECONCILE_PERIOD_SECONDS = 1800;
/** Time allowed for a run to start late and finish. */
export const RECONCILE_GRACE_SECONDS = 900;
/** Two missed runs and the grace on top: older than this is stale. */
export const STALE_AFTER_SECONDS =
  2 * RECONCILE_PERIOD_SECONDS + RECONCILE_GRACE_SECONDS;

export const STATES = ['ok', 'never_ran', 'stale', 'drift'] as const;
export type RecordState = (typeof STATES)[number];

/**
 * What the status route says and the canary reads: counts and times, never an
 * id, a name, an email or an amount.
 */
export interface RecordStatus {
  readonly state: RecordState;
  readonly serverNow: number;
  readonly lastRunAt: number | null;
  readonly ageSeconds: number | null;
  readonly stripePlaces: number | null;
  readonly recordPlaces: number | null;
  readonly unhealed: number | null;
  readonly complete: boolean | null;
}

export const STATUS_KEYS = [
  'state',
  'serverNow',
  'lastRunAt',
  'ageSeconds',
  'stripePlaces',
  'recordPlaces',
  'unhealed',
  'complete',
] as const satisfies readonly (keyof RecordStatus)[];

/**
 * The one judgement of the record, used by the route and, through the route's
 * answer, by the canary. Stale outranks drift: a run from long ago says
 * nothing about now. `now` and `ranAt` are unix seconds.
 */
export function judge(input: {
  readonly latest: Run | null;
  readonly now: number;
}): RecordStatus {
  const { latest, now } = input;
  if (latest === null) {
    return {
      state: 'never_ran',
      serverNow: now,
      lastRunAt: null,
      ageSeconds: null,
      stripePlaces: null,
      recordPlaces: null,
      unhealed: null,
      complete: null,
    };
  }
  const ageSeconds = now - latest.ranAt;
  const behind =
    latest.unhealed > 0 ||
    !latest.complete ||
    latest.stripePlaces !== latest.recordPlaces;
  const state: RecordState =
    ageSeconds > STALE_AFTER_SECONDS ? 'stale' : behind ? 'drift' : 'ok';
  return {
    state,
    serverNow: now,
    lastRunAt: latest.ranAt,
    ageSeconds,
    stripePlaces: latest.stripePlaces,
    recordPlaces: latest.recordPlaces,
    unhealed: latest.unhealed,
    complete: latest.complete,
  };
}

const count = z.number().int().nonnegative().nullable();

const statusSchema = z.object({
  state: z.enum(STATES),
  serverNow: z.number().int(),
  lastRunAt: count,
  ageSeconds: z.number().int().nullable(),
  stripePlaces: count,
  recordPlaces: count,
  unhealed: count,
  complete: z.boolean().nullable(),
});

/** Reads the route's answer. `undefined` when it is not one. */
export function parseStatus(text: string): RecordStatus | undefined {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return undefined;
  }
  const parsed = statusSchema.safeParse(json);
  return parsed.success ? parsed.data : undefined;
}

export function describeStatus(status: RecordStatus): string {
  const age =
    status.ageSeconds === null
      ? 'no run yet'
      : `last run ${String(status.ageSeconds)} s ago`;
  return `${age}, ${String(status.stripePlaces ?? '?')} places in Stripe, ${String(status.recordPlaces ?? '?')} in the record, ${String(status.unhealed ?? '?')} not healed, complete ${String(status.complete ?? '?')}`;
}
