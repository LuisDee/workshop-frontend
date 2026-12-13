import type { Workshop } from './content-schema';

export const FEW_LEFT_THRESHOLD = 10;

export type Places =
  { kind: 'known'; limit: number; count: number } | { kind: 'unknown' };

export const unknownPlaces: Places = { kind: 'unknown' };

const isCount = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) >= 0;

export function knownPlaces(limit: unknown, count: unknown): Places {
  if (isCount(limit) && isCount(count) && limit > 0) {
    return { kind: 'known', limit, count };
  }
  return unknownPlaces;
}

export type Availability =
  | { kind: 'draft' }
  | { kind: 'cancelled' }
  | { kind: 'closed' }
  | { kind: 'sold-out' }
  | { kind: 'few-left'; left: number }
  | { kind: 'on-sale'; places: 'plenty' | 'unknown' };

export function availability(
  state: { workshop: Pick<Workshop, 'status' | 'start'>; places: Places },
  now: Date,
): Availability {
  const { workshop, places } = state;
  if (workshop.status === 'draft') {
    return { kind: 'draft' };
  }
  if (workshop.status === 'cancelled') {
    return { kind: 'cancelled' };
  }
  if (
    workshop.status === 'past' ||
    now.getTime() >= workshop.start.epoch * 1000
  ) {
    return { kind: 'closed' };
  }
  if (workshop.status === 'sold-out') {
    return { kind: 'sold-out' };
  }
  if (places.kind === 'unknown') {
    return { kind: 'on-sale', places: 'unknown' };
  }
  const left = places.limit - places.count;
  if (left <= 0) {
    return { kind: 'sold-out' };
  }
  if (left <= FEW_LEFT_THRESHOLD) {
    return { kind: 'few-left', left };
  }
  return { kind: 'on-sale', places: 'plenty' };
}
