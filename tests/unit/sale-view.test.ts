import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { workshopSchema, type Workshop } from '../../src/lib/content-schema';
import { SALE_VIEWS, frontPageView, titleParts } from '../../src/lib/sale-view';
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
const HOSTS = ['Steph', 'Deja'];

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
    const page = frontPageView(workshop, now, HOSTS);
    expect(page.sale).toBe(state);
    expect(page.view.control === 'buy').toBe(isSelling(state));
  });

  test('every state is in the table', () => {
    expect(Object.keys(SALE_VIEWS).sort()).toEqual(
      ['cancelled', 'draft', 'early', 'on-sale', 'over', 'sold-out'].sort(),
    );
  });

  test('the early price is on sale before the cut-off, from the file', () => {
    const page = frontPageView(withStatus('on-sale'), BEFORE_CUTOFF, HOSTS);
    expect(page.view.label).toBe('Buy now');
    expect(page.heroNote).toBe('$50 early bird, until 31 December EST');
    expect(page.priceLabel).toBe('Pay today');
    expect(page.figure).toEqual({
      kind: 'price',
      money: { amount: '$50', currency: 'USD' },
    });
  });

  test('the standard price is on sale after the cut-off', () => {
    const page = frontPageView(withStatus('on-sale'), AFTER_CUTOFF, HOSTS);
    expect(page.heroNote).toBe('$65 a ticket');
    expect(page.figure).toEqual({
      kind: 'price',
      money: { amount: '$65', currency: 'USD' },
    });
  });

  test('a draft workshop looks like the open price that is current', () => {
    const before = frontPageView(withStatus('draft'), BEFORE_CUTOFF, HOSTS);
    const after = frontPageView(withStatus('draft'), AFTER_CUTOFF, HOSTS);
    expect(before.view.control).toBe('buy');
    expect(before.heroNote).toBe('$50 early bird, until 31 December EST');
    expect(after.heroNote).toBe('$65 a ticket');
  });

  test('sold out has no link, says so, and points to Instagram', () => {
    const page = frontPageView(withStatus('sold-out'), BEFORE_CUTOFF, HOSTS);
    expect(page.view.control).toBe('status');
    expect(page.view.label).toBe('Sold out');
    expect(page.figure).toEqual({ kind: 'word', text: 'Sold out' });
    expect(page.heroNote).toBe(
      'Follow Steph and Deja on Instagram for the next workshop.',
    );
  });

  test.each([
    ['cancelled', 'Cancelled', 'This workshop is cancelled'],
    ['past', 'Sales closed', 'Ticket sales have closed'],
  ] as const)('a %s workshop has no link', (status, label, note) => {
    const page = frontPageView(withStatus(status), BEFORE_CUTOFF, HOSTS);
    expect(page.view.control).toBe('status');
    expect(page.view.label).toBe(label);
    expect(page.heroNote).toBe(note);
  });

  test('a workshop that has started is over, whatever the status', () => {
    const page = frontPageView(withStatus('on-sale'), AFTER_START, HOSTS);
    expect(page.sale).toBe('over');
    expect(page.view.control).toBe('status');
  });

  test('no state words a count of places', () => {
    for (const [, workshop, now] of cases) {
      const page = frontPageView(workshop, now, HOSTS);
      const text = JSON.stringify(page);
      expect(text).not.toMatch(/places? left|limited places/i);
    }
  });
});

describe('the facts on the page come from the workshop file', () => {
  const page = frontPageView(heels, BEFORE_CUTOFF, HOSTS);

  test('date, time, venue and the zone name', () => {
    expect(page.date).toBe('Saturday 23 January 2027');
    expect(page.where).toBe('Mihran K, Burbank');
    expect(page.rows).toEqual([
      { term: 'Date', value: 'Saturday 23 January 2027' },
      { term: 'Time (PST)', value: '1 – 5 PM' },
      { term: 'Where', value: 'Mihran K, Burbank' },
    ]);
  });

  test('the hours, the hosts and the title pieces', () => {
    expect(page.hours).toBe(4);
    expect(page.withHosts).toBe('with Deja & Steph');
    expect(page.hostsSentence).toBe('Deja and Steph');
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
      HOSTS,
    ).heroNote;
    expect(note).toBe('$50 early bird, until 1 July EDT');
  });

  test('a venue with no city is the venue name alone', () => {
    const bare = workshopSchema.parse({
      ...(file as object),
      venue: { name: 'Studio', address: 'to be confirmed' },
    });
    expect(frontPageView(bare, BEFORE_CUTOFF, HOSTS).where).toBe('Studio');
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

  test('a long title keeps every word', () => {
    expect(titleParts('Advanced Heels Workshop Series')).toEqual({
      before: 'Advanced',
      italic: 'Heels',
      after: 'Workshop Series',
    });
  });
});
