import { z } from 'astro/zod';
import type { Run } from './run-log';

export const RECONCILE_PERIOD_SECONDS = 1800;
export const RECONCILE_GRACE_SECONDS = 900;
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
  /** Confirmation emails still to send, null when email is off or unreadable. */
  readonly emailsPending: number | null;
  /** Confirmation emails given up on after every attempt, same null rule. */
  readonly emailsFailed: number | null;
}

export interface EmailCounts {
  readonly pending: number;
  readonly failed: number;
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
  'emailsPending',
  'emailsFailed',
] as const satisfies readonly (keyof RecordStatus)[];

export function judge(input: {
  readonly latest: Run | null;
  readonly now: number;
  readonly emails?: EmailCounts | null;
}): RecordStatus {
  const { latest, now } = input;
  const emailsPending = input.emails?.pending ?? null;
  const emailsFailed = input.emails?.failed ?? null;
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
      emailsPending,
      emailsFailed,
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
    emailsPending,
    emailsFailed,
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
  emailsPending: count.optional().transform((value) => value ?? null),
  emailsFailed: count.optional().transform((value) => value ?? null),
});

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
  const record = `${age}, ${String(status.stripePlaces ?? '?')} places in Stripe, ${String(status.recordPlaces ?? '?')} in the record, ${String(status.unhealed ?? '?')} not healed, complete ${String(status.complete ?? '?')}`;
  if (status.emailsPending === null && status.emailsFailed === null) {
    return record;
  }
  return `${record}, emails ${String(status.emailsPending ?? '?')} pending, ${String(status.emailsFailed ?? '?')} failed`;
}
