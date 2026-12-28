import { earlyNote, standardNote } from './ticket-copy';
import { availabilityText } from './workshop-block';
import type { Workshop } from './content-schema';
import { formatPriceShort, priceAt } from './price';
import { isSelling, saleStateOf, type SaleState } from './sale-state';
import { timeRange, zoneAbbreviation } from './your-time';
import { venueLine } from './workshop-when';

export interface Money {
  readonly amount: string;
  readonly currency: string;
}

export type Figure =
  | { readonly kind: 'price'; readonly money: Money }
  | { readonly kind: 'word'; readonly text: string };

export interface Words {
  readonly tier: 'early' | 'standard';
  readonly price: Money;
  readonly early: Money | undefined;
  readonly capped: boolean;
  readonly earlyUntil: string | undefined;
}

export interface SaleView {
  readonly control: 'buy' | 'status';
  readonly label: string;
  readonly note: (words: Words) => string | undefined;
  readonly priceLabel: string;
  readonly figure: (words: Words) => Figure;
}

const openFigure = (words: Words): Figure => ({
  kind: 'price',
  money: words.tier === 'early' && words.early ? words.early : words.price,
});

const openNote = (words: Words): string =>
  words.tier === 'early' && words.early && words.earlyUntil
    ? earlyNote(words.early.amount, words.earlyUntil, words.capped)
    : standardNote(words.price.amount);

const OPEN: SaleView = {
  control: 'buy',
  label: 'Buy now',
  note: openNote,
  priceLabel: 'Pay today',
  figure: openFigure,
};

const closed = (label: string, note: SaleView['note']): SaleView => ({
  control: 'status',
  label,
  note,
  priceLabel: 'Tickets',
  figure: () => ({ kind: 'word', text: label }),
});

export const SALE_VIEWS: Record<SaleState, SaleView> = {
  draft: OPEN,
  early: OPEN,
  'on-sale': OPEN,
  'sold-out': closed('Sold out', () => undefined),
  cancelled: closed('Canceled', () => availabilityText({ kind: 'cancelled' })),
  over: closed('Sales closed', () => availabilityText({ kind: 'closed' })),
};

export type BuyControl =
  | { readonly kind: 'link'; readonly label: string }
  | { readonly kind: 'soon'; readonly label: string }
  | { readonly kind: 'closed'; readonly label: string };

export const SOON_LABEL = 'On sale soon';

export function buyControl(
  view: SaleView,
  selling: boolean,
  salesOpen: boolean,
): BuyControl {
  if (!selling || view.control !== 'buy') {
    return { kind: 'closed', label: view.label };
  }
  return salesOpen
    ? { kind: 'link', label: view.label }
    : { kind: 'soon', label: SOON_LABEL };
}

export interface Row {
  readonly term: string;
  readonly value: string;
}

export interface FrontPageView {
  readonly sale: SaleState;
  readonly view: SaleView;
  readonly buy: BuyControl;
  readonly title: { before: string; italic: string; after: string };
  readonly withHosts: string;
  readonly date: string;
  readonly where: string;
  readonly footLine: string;
  readonly heroNote: string | undefined;
  readonly priceLabel: string;
  readonly figure: Figure;
  readonly rows: readonly Row[];
}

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

export function titleParts(title: string): FrontPageView['title'] {
  const words = title.split(/\s+/);
  if (words.length < 3) return { before: title, italic: '', after: '' };
  const [first = '', second = '', ...rest] = words;
  return { before: first, italic: second, after: rest.join(' ') };
}

export function frontPageView(
  workshop: Workshop,
  now: Date,
  salesOpen = true,
  tier?: Words['tier'],
): FrontPageView {
  const sale = saleStateOf(workshop, now, tier);
  const view = SALE_VIEWS[sale];
  const quote = priceAt(workshop, now, tier);
  const money = (minorUnits: number): Money => ({
    amount: formatPriceShort(minorUnits, workshop.currency),
    currency: workshop.currency,
  });
  const { earlyBird } = workshop;
  const words: Words = {
    tier: quote.tier,
    capped: earlyBird?.places !== undefined,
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
  };
  const zone = workshop.start.zone;
  const date = longDate(workshop.start.epoch, zone);
  const where = venueLine(workshop.venue);
  return {
    sale,
    view,
    buy: buyControl(view, isSelling(sale), salesOpen),
    title: titleParts(workshop.title),
    withHosts: `with ${workshop.hosts.join(' & ')}`,
    date,
    where,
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
