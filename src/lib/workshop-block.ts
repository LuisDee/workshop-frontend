import type { Workshop } from './content-schema';
import { availability, type Availability, type Places } from './availability';
import { formatPrice, priceAt } from './price';
import { formatInstant, formatWhen } from './when';
import { venuePlace } from './workshop-when';

type Kind = Availability['kind'];

const STATE_TEXT: {
  [K in Kind]: (state: Extract<Availability, { kind: K }>) => string;
} = {
  'on-sale': () => 'Limited places',
  'few-left': ({ left }) =>
    `${String(left)} ${left === 1 ? 'place' : 'places'} left`,
  'sold-out': () => 'Sold out',
  draft: () => 'Tickets are not on sale yet',
  cancelled: () => 'This workshop is cancelled',
  closed: () => 'Ticket sales have closed',
};

export function availabilityText(state: Availability): string {
  const text = STATE_TEXT[state.kind] as (state: Availability) => string;
  return text(state);
}

export interface WorkshopBlockState {
  kind: Kind;
  text: string;
}

export interface WorkshopBlockView {
  title: string;
  startAt: string;
  when: string;
  zone: string;
  venue: string;
  price: { tier: 'early' | 'standard'; text: string };
  earlyBird: string | undefined;
  priceNote: string;
  state: WorkshopBlockState;
}

const PRICE_NOTE = 'The checkout shows the final price.';

export function workshopBlockView(
  workshop: Workshop,
  places: Places,
  now: Date,
): WorkshopBlockView {
  const money = (minorUnits: number) =>
    `${formatPrice(minorUnits, workshop.currency)} ${workshop.currency}`;
  const quote = priceAt(workshop, now);
  const state = availability({ workshop, places }, now);
  return {
    title: workshop.title,
    startAt: workshop.start.at,
    when: formatWhen(workshop.start, workshop.end),
    zone: workshop.start.zone,
    venue: venuePlace(workshop.venue),
    price: { tier: quote.tier, text: money(quote.amount) },
    earlyBird:
      quote.tier === 'early'
        ? `Early-bird price ${money(quote.amount)} until ${formatInstant(quote.deadline)}, then ${money(workshop.price)}.`
        : undefined,
    priceNote: PRICE_NOTE,
    state: {
      kind: state.kind,
      text: availabilityText(state),
    },
  };
}
