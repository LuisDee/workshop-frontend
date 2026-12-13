import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import {
  buildCopy,
  editJson,
  removeCopy,
  type SiteCopy,
} from './support/build-copy';

const file = 'src/content/workshops/beginner-heels-workshop.json';

const forStatus = (status: string) =>
  buildCopy({
    edit: (dir) => {
      editJson(path.join(dir, file), (value) => {
        value.status = status;
        (value.venue as { address: string }).address = '1 Example Street';
      });
    },
  });

const words = (html: string, text: string) =>
  html.split(`>${text}<`).length - 1;

let onSale: SiteCopy;
let soldOut: SiteCopy;

beforeAll(() => {
  onSale = forStatus('on-sale');
  soldOut = forStatus('sold-out');
}, 600_000);

afterAll(() => {
  removeCopy(onSale);
  removeCopy(soldOut);
});

describe('the home page, read with no script, for an open workshop', () => {
  test('says "Limited places" once, in the availability line', () => {
    const html = onSale.read('index.html');
    expect(words(html, 'Limited places')).toBe(1);
    expect(html).toMatch(/data-testid="availability"[^>]*>\s*Limited places/);
  });
});

describe('the home page for a sold out workshop', () => {
  test('keeps the block wording', () => {
    const html = soldOut.read('index.html');
    expect(html).toMatch(/data-testid="workshop-state"[^>]*>\s*Sold out/);
  });
});
