import { test, fc } from '@fast-check/vitest';
import { expect } from 'vitest';
import { formatPrice } from '../../src/lib/price';

const currencies = [
  { code: 'USD', symbol: '$', decimals: 2 },
  { code: 'EUR', symbol: '€', decimals: 2 },
  { code: 'JPY', symbol: '¥', decimals: 0 },
  { code: 'KWD', symbol: 'KWD\u00a0', decimals: 3 },
] as const;

const group = (digits: string) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');

const expectedPrice = (
  minorUnits: number,
  symbol: string,
  decimals: number,
) => {
  const scale = 10 ** decimals;
  const whole = group(String(Math.floor(minorUnits / scale)));
  const fraction = String(minorUnits % scale).padStart(decimals, '0');
  return decimals === 0 ? `${symbol}${whole}` : `${symbol}${whole}.${fraction}`;
};

test.prop([
  fc.integer({ min: 0, max: 10_000_000 }),
  fc.constantFrom(...currencies),
])(
  'formatPrice writes minor units as the currency symbol, grouped whole units and its own decimals',
  (minorUnits, { code, symbol, decimals }) => {
    expect(formatPrice(minorUnits, code)).toBe(
      expectedPrice(minorUnits, symbol, decimals),
    );
  },
);
