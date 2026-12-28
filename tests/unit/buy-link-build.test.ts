import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { formatPriceShort } from '../../src/lib/price';
import { Temporal } from 'temporal-polyfill';
import { buildCopy, removeCopy, type SiteCopy } from './support/build-copy';

const file = JSON.parse(
  readFileSync(
    path.resolve(
      import.meta.dirname,
      '../../src/content/workshops/beginner-heels-workshop.json',
    ),
    'utf8',
  ),
) as {
  slug: string;
  currency: string;
  price: number;
  earlyBird: { price: number; deadline: { at: string; zone: string } };
};

const { at, zone } = file.earlyBird.deadline;
const deadline =
  Temporal.PlainDateTime.from(at).toZonedDateTime(zone).epochMilliseconds /
  1000;
const major = (minorUnits: number) => (minorUnits / 100).toFixed(2);

let lastEarlySecond: SiteCopy;
let firstLateSecond: SiteCopy;
const copies: SiteCopy[] = [];

beforeAll(() => {
  lastEarlySecond = buildCopy({
    env: { SOURCE_DATE_EPOCH: String(deadline), OFFLINE: 'true' },
  });
  firstLateSecond = buildCopy({
    env: { SOURCE_DATE_EPOCH: String(deadline + 1), OFFLINE: 'true' },
  });
  copies.push(lastEarlySecond, firstLateSecond);
}, 600_000);

afterAll(() => {
  copies.forEach(removeCopy);
});

function buyHref(html: string): string | undefined {
  const anchor = /<a\b[^>]*data-testid="buy-link"[^>]*>/.exec(html)?.[0];
  return /\shref="([^"]*)"/.exec(anchor ?? '')?.[1];
}

function sentence(html: string): string {
  const found =
    /data-testid="workshop-early-bird"[^>]*>([^<]*)</.exec(html)?.[1] ?? '';
  return found.replace(/[   ]/g, ' ');
}

describe('the buy control in the HTML the server sends', () => {
  test('is a plain link to the early link in the last second of the early price', () => {
    expect(buyHref(lastEarlySecond.read('index.html'))).toBe(
      `/offline/checkout/${file.slug}?tier=early`,
    );
  });

  test('is a plain link to the standard link one second later', () => {
    expect(buyHref(firstLateSecond.read('index.html'))).toBe(
      `/offline/checkout/${file.slug}?tier=standard`,
    );
  });

  test('is an anchor, not a script-made control, in both builds', () => {
    for (const copy of [lastEarlySecond, firstLateSecond]) {
      expect(copy.read('index.html')).toMatch(
        /<a\b[^>]*data-testid="buy-link"[^>]*\shref="[^"#][^"]*"/,
      );
    }
  });
});

describe('the sentence with both prices and the deadline', () => {
  test('shows both prices, zone and a priced standard checkout route while early is on sale', () => {
    const html = lastEarlySecond.read('index.html');
    const text = sentence(html);
    expect(text).toContain(`$${major(file.earlyBird.price)} ${file.currency}`);
    expect(text).toContain(`$${major(file.price)} ${file.currency}`);
    expect(text).toContain('EST');
    expect(html).toContain(
      `href="/offline/checkout/${file.slug}?tier=standard"`,
    );
    const fallback = /data-testid="standard-fallback"[^>]*>([^<]*)</.exec(html);
    expect(fallback?.[1]?.trim()).toBe(
      `buy a standard ticket for ${formatPriceShort(file.price, file.currency)}`,
    );
  });
  test('says only that early bird has sold out after the deadline, with no early price or link', () => {
    const html = firstLateSecond.read('index.html');
    expect(sentence(html).trim()).toBe('Early bird has sold out.');
    expect(html).not.toContain('standard-fallback');
    expect(html).not.toContain('?tier=early');
  });
});
