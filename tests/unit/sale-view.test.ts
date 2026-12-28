import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { workshopSchema, type Workshop } from '../../src/lib/content-schema';
import {
  SALE_VIEWS,
  buyControl,
  frontPageView,
  titleParts,
} from '../../src/lib/sale-view';
import {
  isSelling,
  saleStateOf,
  type SaleState,
} from '../../src/lib/sale-state';

const file: unknown = JSON.parse(
  readFileSync('src/content/workshops/beginner-heels-workshop.json', 'utf8'),
);
const heels = workshopSchema.parse(file);
const withStatus = (status: Workshop['status']): Workshop => ({
  ...heels,
  status,
});

const BEFORE_CUTOFF = new Date('2026-12-20T12:00:00Z');
const AFTER_CUTOFF = new Date('2027-01-05T12:00:00Z');
const AFTER_START = new Date('2027-01-24T12:00:00Z');

const cases: [SaleState, Workshop, Date][] = [
  ['draft', withStatus('draft'), BEFORE_CUTOFF],
  ['early', withStatus('on-sale'), BEFORE_CUTOFF],
  ['on-sale', withStatus('on-sale'), AFTER_CUTOFF],
  ['sold-out', withStatus('sold-out'), BEFORE_CUTOFF],
  ['cancelled', withStatus('cancelled'), BEFORE_CUTOFF],
  ['over', withStatus('past'), BEFORE_CUTOFF],
];

describe('what a visitor sees in each sale state', () => {
  test.each(cases)('%s', (state, workshop, now) => {
    expect(saleStateOf(workshop, now)).toBe(state);
    const page = frontPageView(workshop, now);
    expect(page.sale).toBe(state);
    expect(page.view.control === 'buy').toBe(isSelling(state));
  });

  test('every state is in the table', () => {
    expect(Object.keys(SALE_VIEWS).sort()).toEqual(
      ['cancelled', 'draft', 'early', 'on-sale', 'over', 'sold-out'].sort(),
    );
  });

  test('the early price is on sale before the cut-off, from the file', () => {
    const page = frontPageView(withStatus('on-sale'), BEFORE_CUTOFF);
    expect(page.view.label).toBe('Buy now');
    expect(page.heroNote).toBe('$50 early bird, until 31 December EST');
    expect(page.priceLabel).toBe('Pay today');
    expect(page.figure).toEqual({
      kind: 'price',
      money: { amount: '$50', currency: 'USD' },
    });
  });

  test('the standard price is on sale after the cut-off', () => {
    const page = frontPageView(withStatus('on-sale'), AFTER_CUTOFF);
    expect(page.heroNote).toBe('$65 a ticket');
    expect(page.figure).toEqual({
      kind: 'price',
      money: { amount: '$65', currency: 'USD' },
    });
  });

  test('a draft workshop looks like the open price that is current', () => {
    const before = frontPageView(withStatus('draft'), BEFORE_CUTOFF);
    const after = frontPageView(withStatus('draft'), AFTER_CUTOFF);
    expect(before.view.control).toBe('buy');
    expect(before.heroNote).toBe('$50 early bird, until 31 December EST');
    expect(after.heroNote).toBe('$65 a ticket');
  });

  test('sold out has no link and says so; the page adds the Instagram line', () => {
    const page = frontPageView(withStatus('sold-out'), BEFORE_CUTOFF);
    expect(page.view.control).toBe('status');
    expect(page.view.label).toBe('Sold out');
    expect(page.figure).toEqual({ kind: 'word', text: 'Sold out' });
    expect(page.priceLabel).toBe('Tickets');
    expect(page.heroNote).toBeUndefined();
  });

  test.each([
    ['cancelled', 'Canceled', 'This workshop is canceled'],
    ['past', 'Sales closed', 'Ticket sales have closed'],
  ] as const)('a %s workshop has no link', (status, label, note) => {
    const page = frontPageView(withStatus(status), BEFORE_CUTOFF);
    expect(page.view.control).toBe('status');
    expect(page.view.label).toBe(label);
    expect(page.heroNote).toBe(note);
  });

  test('a workshop that has started is over, whatever the status', () => {
    const page = frontPageView(withStatus('on-sale'), AFTER_START);
    expect(page.sale).toBe('over');
    expect(page.view.control).toBe('status');
  });

  test('no state words a count of places', () => {
    for (const [, workshop, now] of cases) {
      const page = frontPageView(workshop, now);
      const text = JSON.stringify(page);
      expect(text).not.toMatch(/places? left|limited places/i);
    }
  });
});

describe('the facts on the page come from the workshop file', () => {
  const page = frontPageView(heels, BEFORE_CUTOFF);

  test('date, time, venue and the zone name', () => {
    expect(page.date).toBe('Saturday 23 January 2027');
    expect(page.where).toBe(
      'Mihran K Studios, 135 N Victory Blvd, Burbank, CA 91502',
    );
    expect(page.rows).toEqual([
      { term: 'Date', value: 'Saturday 23 January 2027' },
      { term: 'Time (PST)', value: '1 – 5 PM' },
      {
        term: 'Where',
        value: 'Mihran K Studios, 135 N Victory Blvd, Burbank, CA 91502',
      },
    ]);
  });

  test('the foot line names the workshop, the date and the venue', () => {
    expect(page.footLine).toBe(
      'Beginner Heels Workshop, Saturday 23 January 2027, Mihran K Studios, 135 N Victory Blvd, Burbank, CA 91502.',
    );
  });

  test('a workshop with no early bird sells at its one price', () => {
    const single = { ...heels };
    delete single.earlyBird;
    const plain = frontPageView(single, BEFORE_CUTOFF);
    expect(plain.heroNote).toBe('$65 a ticket');
    expect(plain.figure).toEqual({
      kind: 'price',
      money: { amount: '$65', currency: 'USD' },
    });
  });

  test('the hosts and the title pieces', () => {
    expect(page.withHosts).toBe('with Deja & Steph');
    expect(page.title).toEqual({
      before: 'Beginner',
      italic: 'Heels',
      after: 'Workshop',
    });
  });

  test('the early bird ends in the deadline zone, not the venue zone', () => {
    const summer = workshopSchema.parse({
      ...(file as object),
      earlyBird: {
        price: 5000,
        deadline: { at: '2026-07-01T23:59:59', zone: 'America/New_York' },
      },
    });
    const note = frontPageView(
      summer,
      new Date('2026-06-01T00:00:00Z'),
    ).heroNote;
    expect(note).toBe('$50 early bird, until 1 July EDT');
  });

  test('a venue with no city is the venue name alone', () => {
    const bare = workshopSchema.parse({
      ...(file as object),
      venue: { name: 'Studio', address: 'to be confirmed' },
    });
    expect(frontPageView(bare, BEFORE_CUTOFF).where).toBe('Studio');
  });
});

describe('titleParts', () => {
  test('a short title is plain', () => {
    expect(titleParts('Heels')).toEqual({
      before: 'Heels',
      italic: '',
      after: '',
    });
  });

  test('a title of two words is not split', () => {
    expect(titleParts('Heels Workshop')).toEqual({
      before: 'Heels Workshop',
      italic: '',
      after: '',
    });
  });

  test('a double space in a title leaves no empty piece', () => {
    expect(titleParts('Beginner  Heels Workshop')).toEqual({
      before: 'Beginner',
      italic: 'Heels',
      after: 'Workshop',
    });
  });

  test('a long title keeps every word', () => {
    expect(titleParts('Advanced Heels Workshop Series')).toEqual({
      before: 'Advanced',
      italic: 'Heels',
      after: 'Workshop Series',
    });
  });
});

describe('the buy control when sales are switched off', () => {
  const selling: [SaleState, Workshop, Date][] = cases.filter(([state]) =>
    isSelling(state),
  );
  const notSelling = cases.filter(([state]) => !isSelling(state));

  test.each(selling)('%s: open sales give the Buy now link', (_s, w, now) => {
    expect(frontPageView(w, now, true).buy).toEqual({
      kind: 'link',
      label: 'Buy now',
    });
    expect(frontPageView(w, now).buy.kind).toBe('link');
  });

  test.each(selling)('%s: closed sales say On sale soon', (_s, w, now) => {
    const page = frontPageView(w, now, false);
    expect(page.buy).toEqual({ kind: 'soon', label: 'On sale soon' });
    expect(page.heroNote).toBe(frontPageView(w, now, true).heroNote);
    expect(page.figure).toEqual(frontPageView(w, now, true).figure);
  });

  test('a link needs both a sale that is on and a view that sells', () => {
    expect(buyControl(SALE_VIEWS.early, false, true)).toEqual({
      kind: 'closed',
      label: 'Buy now',
    });
    expect(buyControl(SALE_VIEWS['sold-out'], true, true)).toEqual({
      kind: 'closed',
      label: 'Sold out',
    });
  });

  test.each(notSelling)('%s: the switch changes nothing', (_s, w, now) => {
    expect(frontPageView(w, now, false)).toEqual(frontPageView(w, now, true));
    expect(frontPageView(w, now, false).buy.kind).toBe('closed');
  });
});
