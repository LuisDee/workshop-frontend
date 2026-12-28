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
  tier?: PriceQuote['tier'],
): PriceQuote {
  const { earlyBird, price, currency } = workshop;
  if (
    tier !== 'standard' &&
    earlyBird &&
    now.getTime() <= earlyBird.deadline.epoch * 1000
  ) {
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

export function formatPriceShort(minorUnits: number, currency: string): string {
  const probe = new Intl.NumberFormat(LOCALE, { style: 'currency', currency });
  const digits = probe.resolvedOptions().maximumFractionDigits ?? 2;
  const whole = minorUnits % 10 ** digits === 0;
  return new Intl.NumberFormat(LOCALE, {
    style: 'currency',
    currency,
    minimumFractionDigits: whole ? 0 : digits,
    maximumFractionDigits: whole ? 0 : digits,
  }).format(minorUnits / 10 ** digits);
}
