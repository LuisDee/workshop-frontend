import { test, fc } from '@fast-check/vitest';
import { expect } from 'vitest';
import { currencies as schemaCurrencies } from '../../src/lib/content-schema';
import { formatPrice } from '../../src/lib/price';

const currencies = [
  { code: 'USD', symbol: '$', decimals: 2 },
  { code: 'EUR', symbol: '€', decimals: 2 },
  { code: 'GBP', symbol: '£', decimals: 2 },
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

test.prop([
  fc.integer({ min: 0, max: 10_000_000 }),
  fc.constantFrom(...schemaCurrencies),
])(
  'every currency the content schema accepts prints with two decimals',
  (minorUnits, code) => {
    expect(formatPrice(minorUnits, code)).toMatch(
      /^\D+\d{1,3}(,\d{3})*\.\d{2}$/,
    );
  },
);

test('the table covers every currency the content schema accepts', () => {
  for (const code of schemaCurrencies) {
    expect(currencies.map((c) => c.code)).toContain(code);
  }
});

test.each([
  [0, 'USD', '$0.00'],
  [5, 'USD', '$0.05'],
  [5000, 'USD', '$50.00'],
  [6500, 'USD', '$65.00'],
  [123456789, 'EUR', '€1,234,567.89'],
  [6500, 'GBP', '£65.00'],
])('formatPrice(%i, %s) is %s', (minorUnits, code, expected) => {
  expect(formatPrice(minorUnits, code)).toBe(expected);
});
