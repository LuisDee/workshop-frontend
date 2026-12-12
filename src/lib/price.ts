import type { Instant, MinorUnits, Workshop } from './content-schema';
import { LOCALE } from './locale';

export type PriceQuote =
  | {
      tier: 'early';
      amount: MinorUnits;
      currency: Workshop['currency'];
      deadline: Instant;
    }
  | { tier: 'standard'; amount: MinorUnits; currency: Workshop['currency'] };

export function priceAt(
  workshop: Pick<Workshop, 'price' | 'currency' | 'earlyBird'>,
  now: Date,
): PriceQuote {
  const { earlyBird, price, currency } = workshop;
  if (earlyBird && now.getTime() <= earlyBird.deadline.epoch * 1000) {
    return {
      tier: 'early',
      amount: earlyBird.price,
      currency,
      deadline: earlyBird.deadline,
    };
  }
  return { tier: 'standard', amount: price, currency };
}

export function formatPrice(minorUnits: number, currency: string): string {
  const formatter = new Intl.NumberFormat(LOCALE, {
    style: 'currency',
    currency,
  });
  const digits = formatter.resolvedOptions().maximumFractionDigits ?? 2;
  return formatter.format(minorUnits / 10 ** digits);
}
