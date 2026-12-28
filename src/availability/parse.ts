import type { Places } from './types';

export const UNKNOWN: Places = { kind: 'unknown' };

const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

export function parsePlaces(body: unknown): Places {
  if (typeof body !== 'object' || body === null) return UNKNOWN;
  const { kind, tier, limit, count, left, soldOut, readAt } = body as Record<
    string,
    unknown
  >;
  if (
    tier !== undefined &&
    (kind !== 'known' ||
      soldOut !== false ||
      (tier !== 'early' && tier !== 'standard'))
  )
    return UNKNOWN;
  if (kind === 'closed') {
    if (typeof readAt !== 'string' || Number.isNaN(Date.parse(readAt))) {
      return UNKNOWN;
    }
    return { kind, readAt };
  }
  if (
    kind !== 'known' ||
    !isCount(limit) ||
    limit === 0 ||
    !isCount(count) ||
    !isCount(left) ||
    typeof soldOut !== 'boolean' ||
    typeof readAt !== 'string'
  ) {
    return UNKNOWN;
  }
  if (
    left !== Math.max(0, limit - count) ||
    soldOut !== count >= limit ||
    Number.isNaN(Date.parse(readAt))
  ) {
    return UNKNOWN;
  }
  return {
    ...(tier === undefined ? {} : { tier }),
    kind,
    limit,
    count,
    left,
    soldOut,
    readAt,
  };
}
