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
let cancelled: SiteCopy;
let over: SiteCopy;

beforeAll(() => {
  onSale = forStatus('on-sale');
  soldOut = forStatus('sold-out');
  cancelled = forStatus('cancelled');
  over = forStatus('past');
}, 600_000);

afterAll(() => {
  removeCopy(onSale);
  removeCopy(soldOut);
  removeCopy(cancelled);
  removeCopy(over);
});

describe('the home page, read with no script, for an open workshop', () => {
  test('prints no count of places, and the live line starts hidden', () => {
    const html = onSale.read('index.html');
    expect(html).not.toMatch(/places? left|limited places/i);
    expect(html).toMatch(/data-testid="availability"[^>]*\shidden/);
    expect(html).toMatch(/data-testid="buy-link"/);
  });
});

describe('the home page for a sold out workshop', () => {
  test('says so, with no buy link and no count', () => {
    const html = soldOut.read('index.html');
    expect(words(html, 'Sold out')).toBeGreaterThan(0);
    expect(html).toMatch(/data-testid="sale-status"/);
    expect(html).not.toMatch(/data-testid="buy-link/);
    expect(html).not.toMatch(/places? left|limited places/i);
  });
});

describe.each([
  ['cancelled', () => cancelled, 'Cancelled', 'This workshop is cancelled'],
  ['past', () => over, 'Sales closed', 'Ticket sales have closed'],
])('the home page for a %s workshop', (_status, copy, label, note) => {
  test('shows its label and note with no buy link', () => {
    const html = copy().read('index.html');
    expect(words(html, label)).toBeGreaterThan(0);
    expect(html).toContain(note);
    expect(html).toMatch(/data-testid="sale-status"/);
    expect(html).not.toMatch(/data-testid="buy-link/);
  });
});
