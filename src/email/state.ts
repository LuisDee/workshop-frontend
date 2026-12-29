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

/**
 * A skip that stops holding: a newer edit replaced the address and it has come
 * back, or the address was too old and has been typed in again since. A skip
 * sends nothing, so trying again cannot double a message.
 */
const lapsed = (event: EmailLogEvent, since: number): boolean =>
  event.event === 'skipped' &&
  (event.reason === 'superseded' ||
    (event.reason === 'too-old' && since >= event.at - POLICY.maxAgeSeconds));

export function foldIntent(
  events: readonly EmailLogEvent[],
  now: number,
  since = 0,
): IntentState {
  const all = [...events].sort((a, b) => a.seq - b.seq);
  // Only what came after the last lapsed skip counts towards the attempts.
  const log = all.slice(all.findLastIndex((e) => lapsed(e, since)) + 1);
  const last = log.at(-1);
  if (last === undefined) {
    return { state: 'due', nextSeq: (all.at(-1)?.seq ?? 0) + 1, attempt: 1 };
  }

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

export function countsFor(
  intents: readonly Intent[],
  events: readonly EmailLogEvent[],
  now: number,
): Counts {
  const grouped = groupEvents(events);
  let pending = 0;
  let failed = 0;
  for (const intent of intents) {
    const { state } = foldIntent(
      eventsOf(grouped, intent),
      now,
      intent.createdAt,
    );
    if (state === 'failed') failed += 1;
    else if (state === 'due' || state === 'waiting' || state === 'in_flight') {
      pending += 1;
    }
  }
  return { pending, failed };
}
