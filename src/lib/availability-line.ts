import type { Places } from '../availability/types';

export const FRESH_MS = 30_000;

export interface Read {
  readonly places: Places;
  readonly fetchedAt: number;
}

export type AvailabilityLine =
  | { readonly kind: 'limited' }
  | { readonly kind: 'left'; readonly left: number }
  | { readonly kind: 'sold-out' };

const LIMITED: AvailabilityLine = { kind: 'limited' };

export function availabilityLine(
  read: Read | undefined,
  now: number,
): AvailabilityLine {
  if (read?.places.kind !== 'known') return LIMITED;
  const age = now - read.fetchedAt;
  if (age < 0 || age > FRESH_MS) return LIMITED;
  const { limit, count } = read.places;
  return count >= limit
    ? { kind: 'sold-out' }
    : { kind: 'left', left: limit - count };
}

export function availabilityText(line: AvailabilityLine): string {
  switch (line.kind) {
    case 'limited':
      return 'Limited places';
    case 'sold-out':
      return 'Sold out';
    case 'left':
      return line.left === 1
        ? '1 place left'
        : `${String(line.left)} places left`;
  }
}
