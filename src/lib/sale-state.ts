// The one model of whether a workshop can take money. Sync, page and
// availability endpoint all derive from it, so they cannot disagree.
// Draft stays selling on purpose: the real content file is a draft and the
// buy flow runs on it. A draft whose start has passed is over.
import type { Workshop } from './content-schema';
import { priceAt } from './price';

export type SaleState =
  'draft' | 'early' | 'on-sale' | 'sold-out' | 'cancelled' | 'over';

export function saleStateOf(
  workshop: Pick<
    Workshop,
    'status' | 'start' | 'earlyBird' | 'price' | 'currency'
  >,
  now: Date,
): SaleState {
  const started = now.getTime() >= workshop.start.epoch * 1000;
  if (workshop.status === 'cancelled') return 'cancelled';
  if (workshop.status === 'past' || started) return 'over';
  if (workshop.status === 'sold-out') return 'sold-out';
  if (workshop.status === 'draft') return 'draft';
  return priceAt(workshop, now).tier === 'early' ? 'early' : 'on-sale';
}

export function isSelling(state: SaleState): boolean {
  return state === 'early' || state === 'on-sale' || state === 'draft';
}
