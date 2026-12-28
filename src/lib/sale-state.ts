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
  tier?: 'early' | 'standard',
): SaleState {
  const started = now.getTime() >= workshop.start.epoch * 1000;
  if (workshop.status === 'cancelled') return 'cancelled';
  if (workshop.status === 'past' || started) return 'over';
  if (workshop.status === 'sold-out') return 'sold-out';
  if (workshop.status === 'draft') return 'draft';
  return priceAt(workshop, now, tier).tier === 'early' ? 'early' : 'on-sale';
}

const SELLS: Record<SaleState, boolean> = {
  draft: true,
  early: true,
  'on-sale': true,
  'sold-out': false,
  cancelled: false,
  over: false,
};

export const isSelling = (state: SaleState): boolean => SELLS[state];
