import type { Workshop } from './content-schema';
import { availability, type Availability, type Places } from './availability';
import { formatPrice, priceAt } from './price';
import { formatInstant, formatWhen } from './when';
import { venuePlace } from './workshop-when';

type Kind = Availability['kind'];

const STATE_TEXT: Record<Exclude<Kind, 'few-left'>, string> = {
  'on-sale': 'Limited places',
  'sold-out': 'Sold out',
  draft: 'Tickets are not on sale yet',
  cancelled: 'This workshop is cancelled',
  closed: 'Ticket sales have closed',
};

export function availabilityText(state: Availability): string {
  if (state.kind === 'few-left') {
    const { left } = state;
    return `${String(left)} ${left === 1 ? 'place' : 'places'} left`;
  }
  return STATE_TEXT[state.kind];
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
  payToday: string;
  price: string;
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
  const state = availability({ workshop, places }, now);
  return {
    title: workshop.title,
    startAt: workshop.start.at,
    when: formatWhen(workshop.start, workshop.end),
    zone: workshop.start.zone,
    venue: venuePlace(workshop.venue),
    payToday: money(priceAt(workshop, now).amount),
    price: money(workshop.price),
    earlyBird:
      workshop.earlyBird === undefined
        ? undefined
        : `Early-bird price ${money(workshop.earlyBird.price)} until ${formatInstant(workshop.earlyBird.deadline)}, then ${money(workshop.price)}.`,
    priceNote: PRICE_NOTE,
    state: {
      kind: state.kind,
      text: availabilityText(state),
    },
  };
}
