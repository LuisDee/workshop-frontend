import type { Places } from '../availability/types';

export const FRESH_MS = 30_000;
export const SKEW_MS = 5 * 1000;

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
  if (read?.places.kind !== 'known' && read?.places.kind !== 'closed') {
    return LIMITED;
  }
  const age = now - read.fetchedAt;
  if (age < 0 || age > FRESH_MS) return LIMITED;
  const readAge = now - Date.parse(read.places.readAt);
  if (Number.isNaN(readAge) || readAge < -SKEW_MS || readAge > FRESH_MS) {
    return LIMITED;
  }
  if (read.places.kind === 'closed') return { kind: 'sold-out' };
  const { left, soldOut } = read.places;
  return soldOut ? { kind: 'sold-out' } : { kind: 'left', left };
}

export function staleAt(read: Read): number {
  const requested = read.fetchedAt + FRESH_MS;
  if (read.places.kind === 'unknown') return requested;
  return Math.min(requested, Date.parse(read.places.readAt) + FRESH_MS);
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
