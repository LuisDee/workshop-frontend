import { availabilityText } from './workshop-block';
import type { Workshop } from './content-schema';
import { formatPriceShort, priceAt } from './price';
import { saleStateOf, type SaleState } from './sale-state';
import { timeRange } from './your-time';
import { venueLine } from './workshop-when';

export interface Money {
  readonly amount: string;
  readonly currency: string;
}

export type Figure =
  | { readonly kind: 'price'; readonly money: Money }
  | { readonly kind: 'word'; readonly text: string };

/** What a sale state needs from the workshop file to word itself. */
export interface Words {
  readonly tier: 'early' | 'standard';
  readonly price: Money;
  readonly early: Money | undefined;
  /** "31 December EST", the day the early price ends in the deadline's own zone. */
  readonly earlyUntil: string | undefined;
  readonly follow: string;
}

export interface SaleView {
  /** buy is the checkout link. status is a flat pill with no link. */
  readonly control: 'buy' | 'status';
  readonly label: string;
  readonly note: (words: Words) => string | undefined;
  readonly priceLabel: string;
  readonly figure: (words: Words) => Figure;
  /** The early-bird sentence and the fine print belong to a card that sells. */
  readonly sells: boolean;
}

const openFigure = (words: Words): Figure => ({
  kind: 'price',
  money: words.tier === 'early' && words.early ? words.early : words.price,
});

const openNote = (words: Words): string =>
  words.tier === 'early' && words.early && words.earlyUntil
    ? `${words.early.amount} early bird, until ${words.earlyUntil}`
    : `${words.price.amount} a ticket`;

const OPEN: SaleView = {
  control: 'buy',
  label: 'Buy now',
  note: openNote,
  priceLabel: 'Pay today',
  figure: openFigure,
  sells: true,
};

const closed = (label: string, note: SaleView['note']): SaleView => ({
  control: 'status',
  label,
  note,
  priceLabel: 'Tickets',
  figure: () => ({ kind: 'word', text: label }),
  sells: false,
});

/** One row for every sale state. A state left out does not compile. */
export const SALE_VIEWS: Record<SaleState, SaleView> = {
  draft: OPEN,
  early: OPEN,
  'on-sale': OPEN,
  'sold-out': closed('Sold out', (words) => words.follow),
  cancelled: closed('Cancelled', () => availabilityText({ kind: 'cancelled' })),
  over: closed('Sales closed', () => availabilityText({ kind: 'closed' })),
};

export interface Row {
  readonly term: string;
  readonly value: string;
}

export interface FrontPageView {
  readonly sale: SaleState;
  readonly view: SaleView;
  readonly title: { before: string; italic: string; after: string };
  readonly withHosts: string;
  readonly hostsSentence: string;
  readonly date: string;
  readonly where: string;
  readonly hours: number;
  readonly footLine: string;
  readonly heroNote: string | undefined;
  readonly priceLabel: string;
  readonly figure: Figure;
  readonly rows: readonly Row[];
}

const zoneAbbreviation = (zone: string, epoch: number): string =>
  new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'short' })
    .formatToParts(epoch * 1000)
    .find((part) => part.type === 'timeZoneName')?.value ?? zone;

/** "Saturday 23 January 2027", built from parts so the ICU version cannot add a comma. */
function longDate(epoch: number, zone: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).formatToParts(epoch * 1000);
  const get = (type: string) =>
    parts.find((part) => part.type === type)?.value ?? '';
  return `${get('weekday')} ${get('day')} ${get('month')} ${get('year')}`;
}

/** Splits "Beginner Heels Workshop" into its three set pieces: plain, italic, lilac. */
export function titleParts(title: string): FrontPageView['title'] {
  const words = title.split(/\s+/);
  if (words.length < 3) return { before: title, italic: '', after: '' };
  const [first = '', second = '', ...rest] = words;
  return { before: first, italic: second, after: rest.join(' ') };
}

export function frontPageView(
  workshop: Workshop,
  now: Date,
  followHosts: readonly string[],
): FrontPageView {
  const sale = saleStateOf(workshop, now);
  const view = SALE_VIEWS[sale];
  const quote = priceAt(workshop, now);
  const money = (minorUnits: number): Money => ({
    amount: formatPriceShort(minorUnits, workshop.currency),
    currency: workshop.currency,
  });
  const { earlyBird } = workshop;
  const words: Words = {
    tier: quote.tier,
    price: money(workshop.price),
    early: earlyBird === undefined ? undefined : money(earlyBird.price),
    earlyUntil:
      earlyBird === undefined
        ? undefined
        : `${new Intl.DateTimeFormat('en-GB', {
            timeZone: earlyBird.deadline.zone,
            day: 'numeric',
            month: 'long',
          }).format(
            earlyBird.deadline.epoch * 1000,
          )} ${zoneAbbreviation(earlyBird.deadline.zone, earlyBird.deadline.epoch)}`,
    follow: `Follow ${new Intl.ListFormat('en-US', { type: 'conjunction' }).format(followHosts)} on Instagram for the next workshop.`,
  };
  const zone = workshop.start.zone;
  const date = longDate(workshop.start.epoch, zone);
  const where = venueLine(workshop.venue);
  const hosts = new Intl.ListFormat('en-US', { type: 'conjunction' });
  return {
    sale,
    view,
    title: titleParts(workshop.title),
    withHosts: `with ${workshop.hosts.join(' & ')}`,
    hostsSentence: hosts.format(workshop.hosts),
    date,
    where,
    hours: Math.round((workshop.end.epoch - workshop.start.epoch) / 3600),
    footLine: `${workshop.title}, ${date}, ${where}.`,
    heroNote: view.note(words),
    priceLabel: view.priceLabel,
    figure: view.figure(words),
    rows: [
      { term: 'Date', value: date },
      {
        term: `Time (${zoneAbbreviation(zone, workshop.start.epoch)})`,
        value: timeRange(workshop.start.epoch, workshop.end.epoch, zone),
      },
      { term: 'Where', value: where },
    ],
  };
}
