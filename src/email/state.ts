import { POLICY, type EmailLogEvent, type Intent, type Subject } from './ports';

export type IntentState =
  | {
      readonly state: 'due';
      readonly nextSeq: number;
      readonly attempt: number;
    }
  | { readonly state: 'waiting'; readonly until: number }
  | { readonly state: 'in_flight'; readonly until: number }
  | { readonly state: 'sent'; readonly providerId: string | null }
  | {
      readonly state: 'failed';
      readonly recorded: boolean;
      readonly reason: string;
      readonly nextSeq: number;
      readonly attempts: number;
    }
  | { readonly state: 'skipped'; readonly reason: string | null };

/** Money states that can be settled in the buyer's favor afterwards. */
const MONEY_SKIPS: readonly (string | null)[] = ['refunded', 'disputed'];

/**
 * A skip that stops holding: a newer edit replaced the address and it has come
 * back; or a correction was too old, or was skipped over money, and the address
 * has been typed in again. The drain then checks again.
 */
const lapsed = (
  event: EmailLogEvent,
  editedAt: number | undefined,
): boolean => {
  if (event.reason === 'superseded') return true;
  if (editedAt === undefined) return false;
  if (event.reason === 'too-old') {
    return editedAt >= event.at - POLICY.maxAgeSeconds;
  }
  return MONEY_SKIPS.includes(event.reason) && editedAt > event.at;
};

/** The claims that may have reached the provider: all but those answered by a skip. */
export const mayHaveSent = (
  events: readonly EmailLogEvent[],
  sentNothing: (answer: EmailLogEvent) => boolean = (answer) =>
    answer.event === 'skipped',
): EmailLogEvent[] =>
  [...events]
    .sort((a, b) => a.seq - b.seq)
    .filter((e, i, log) => {
      const answer = log[i + 1];
      return (
        e.event === 'claimed' && !(answer !== undefined && sentNothing(answer))
      );
    });

export function foldIntent(
  events: readonly EmailLogEvent[],
  now: number,
  editedAt?: number,
): IntentState {
  const log = [...events].sort((a, b) => a.seq - b.seq);
  const last = log.at(-1);
  if (last === undefined) return { state: 'due', nextSeq: 1, attempt: 1 };

  if (last.event === 'sent') {
    return { state: 'sent', providerId: last.providerId };
  }
  if (last.event === 'skipped' && !lapsed(last, editedAt)) {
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
  const claims = mayHaveSent(
    log,
    (answer) => answer.event === 'skipped' && lapsed(answer, editedAt),
  );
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

type Identity = Subject & { readonly sessionId: string };

const keyOf = (item: Identity): string =>
  item.kind === 'corrected-confirmation'
    ? `${item.kind}:${item.sessionId}:${item.address}`
    : `${item.kind}:${item.sessionId}`;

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
  intent: Identity,
): readonly EmailLogEvent[] => grouped.get(keyOf(intent)) ?? [];

/** `foldIntent` for one intent: only a correction has an edit to date it by. */
export const foldFor = (
  intent: Intent,
  events: readonly EmailLogEvent[],
  now: number,
): IntentState =>
  foldIntent(
    events,
    now,
    intent.kind === 'corrected-confirmation' ? intent.editedAt : undefined,
  );

export function countsFor(
  intents: readonly Intent[],
  events: readonly EmailLogEvent[],
  now: number,
): Counts {
  const grouped = groupEvents(events);
  let pending = 0;
  let failed = 0;
  for (const intent of intents) {
    const { state } = foldFor(intent, eventsOf(grouped, intent), now);
    if (state === 'failed') failed += 1;
    else if (state === 'due' || state === 'waiting' || state === 'in_flight') {
      pending += 1;
    }
  }
  return { pending, failed };
}
