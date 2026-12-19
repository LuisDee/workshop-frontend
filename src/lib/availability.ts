import type { Workshop } from './content-schema';
import { saleStateOf } from './sale-state';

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
  state: {
    workshop: Pick<
      Workshop,
      'status' | 'start' | 'earlyBird' | 'price' | 'currency'
    >;
    places: Places;
  },
  now: Date,
): Availability {
  const { workshop, places } = state;
  if (workshop.status === 'draft') {
    return { kind: 'draft' };
  }
  const sale = saleStateOf(workshop, now);
  if (sale === 'cancelled') {
    return { kind: 'cancelled' };
  }
  if (sale === 'over') {
    return { kind: 'closed' };
  }
  if (sale === 'sold-out') {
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
