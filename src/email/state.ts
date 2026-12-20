import {
  POLICY,
  type EmailLogEvent,
  type EmailKind,
  type Intent,
} from './ports';

export type IntentState =
  | {
      readonly state: 'due';
      /** The `seq` the claim takes. */
      readonly nextSeq: number;
      /** The number of the attempt this claim starts, from 1. */
      readonly attempt: number;
    }
  | { readonly state: 'waiting'; readonly until: number }
  | { readonly state: 'in_flight'; readonly until: number }
  | { readonly state: 'sent'; readonly providerId: string | null }
  | {
      readonly state: 'failed';
      /** False when the log holds no `failed` row yet: the drain writes it at `nextSeq`. */
      readonly recorded: boolean;
      readonly reason: string;
      readonly nextSeq: number;
      /** Attempts used so far, counted from `claimed` rows. */
      readonly attempts: number;
    }
  | { readonly state: 'skipped'; readonly reason: string | null };

/**
 * The state of one intent, folded from its log rows in any order. Pure.
 * Attempts are the `claimed` rows. Nothing starts more than
 * `POLICY.retryWindowSeconds` after the first claim, or after the fifth claim.
 */
export function foldIntent(
  events: readonly EmailLogEvent[],
  now: number,
): IntentState {
  const log = [...events].sort((a, b) => a.seq - b.seq);
  const last = log.at(-1);
  if (last === undefined) return { state: 'due', nextSeq: 1, attempt: 1 };

  if (last.event === 'sent') {
    return { state: 'sent', providerId: last.providerId };
  }
  if (last.event === 'skipped') {
    return { state: 'skipped', reason: last.reason };
  }
  if (last.event === 'failed') {
    return {
      state: 'failed',
      recorded: true,
      reason: last.reason ?? 'unknown',
      nextSeq: last.seq + 1,
      attempts: log.filter((e) => e.event === 'claimed').length,
    };
  }

  const nextSeq = last.seq + 1;
  const claims = log.filter((e) => e.event === 'claimed');
  const first = claims[0];

  if (last.event === 'claimed' && now - last.at < POLICY.leaseSeconds) {
    return { state: 'in_flight', until: last.at + POLICY.leaseSeconds };
  }
  const unrecorded = (reason: string): IntentState => ({
    state: 'failed',
    recorded: false,
    reason,
    nextSeq,
    attempts: claims.length,
  });
  if (first !== undefined && now - first.at > POLICY.retryWindowSeconds) {
    return unrecorded('retry-window');
  }
  if (claims.length >= POLICY.maxAttempts) {
    return unrecorded('attempts-exhausted');
  }
  if (last.event === 'retry') {
    const wait = POLICY.backoffSeconds[claims.length - 1] ?? 0;
    if (now < last.at + wait) {
      return { state: 'waiting', until: last.at + wait };
    }
  }
  return { state: 'due', nextSeq, attempt: claims.length + 1 };
}

export interface Counts {
  readonly pending: number;
  readonly failed: number;
}

const keyOf = (item: { sessionId: string; kind: EmailKind }): string =>
  `${item.kind}:${item.sessionId}`;

export function groupEvents(
  events: readonly EmailLogEvent[],
): Map<string, EmailLogEvent[]> {
  const grouped = new Map<string, EmailLogEvent[]>();
  for (const event of events) {
    const key = keyOf(event);
    grouped.set(key, [...(grouped.get(key) ?? []), event]);
  }
  return grouped;
}

export const eventsOf = (
  grouped: ReadonlyMap<string, readonly EmailLogEvent[]>,
  intent: Intent,
): readonly EmailLogEvent[] => grouped.get(keyOf(intent)) ?? [];

/** Pending is due, waiting or in flight. Failed includes a failure the drain has not written yet. */
export function countsFor(
  intents: readonly Intent[],
  events: readonly EmailLogEvent[],
  now: number,
): Counts {
  const grouped = groupEvents(events);
  let pending = 0;
  let failed = 0;
  for (const intent of intents) {
    const { state } = foldIntent(eventsOf(grouped, intent), now);
    if (state === 'failed') failed += 1;
    else if (state === 'due' || state === 'waiting' || state === 'in_flight') {
      pending += 1;
    }
  }
  return { pending, failed };
}
