import { describe, expect, test as vitest } from 'vitest';
import { test, fc } from '@fast-check/vitest';
import { Temporal } from 'temporal-polyfill';
import { statuses, type Workshop } from '../../src/lib/content-schema';
import { knownPlaces, unknownPlaces } from '../../src/lib/availability';
import { formatPrice } from '../../src/lib/price';
import { formatInstant, formatWhen } from '../../src/lib/when';
import {
  availabilityText,
  workshopBlockView,
  type WorkshopBlockView,
} from '../../src/lib/workshop-block';
import {
  currencyArb,
  hasEarlyBird,
  isWorkshop,
  localDateTimeArb,
  parseWorkshop,
  zoneArb,
} from './support/workshops';

const DAY = 86_400_000;
const plain = (text: string) => text.replace(new RegExp('[   ]', 'g'), ' ');

const everything = (view: WorkshopBlockView) =>
  plain(
    [
      view.title,
      view.when,
      view.zone,
      view.venue,
      view.price,
      view.earlyBird ?? '',
      view.priceNote,
      view.state.text,
    ].join('\n'),
  );

const workshopOf = (overrides: Parameters<typeof parseWorkshop>[0]) => {
  const workshop = parseWorkshop(overrides);
  if (!workshop) throw new Error('fixture workshop did not parse');
  return workshop;
};

const open = (workshop: Workshop) =>
  new Date(workshop.start.epoch * 1000 - 30 * DAY);

const weekdays = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];
const months = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const longDate = (day: Temporal.ZonedDateTime) =>
  `${weekdays[day.dayOfWeek - 1] ?? ''}, ${months[day.month - 1] ?? ''} ${String(day.day)}, ${String(day.year)}`;

const placesLeft = (left: number) =>
  `${String(left)} ${left === 1 ? 'place' : 'places'} left`;

const orEmpty = (text: string | undefined) => text ?? '';

describe('the block text across zones and currencies', () => {
  test.prop([zoneArb, localDateTimeArb, currencyArb], { numRuns: 300 })(
    'names the date, the zone and the price with its code',
    (zone, start, currency) => {
      const workshop = parseWorkshop({ zone, start, currency });
      fc.pre(isWorkshop(workshop));
      const view = workshopBlockView(workshop, unknownPlaces, open(workshop));
      const text = everything(view);
      const day = Temporal.Instant.fromEpochMilliseconds(
        workshop.start.epoch * 1000,
      ).toZonedDateTimeISO(zone);
      expect(text).toContain(plain(formatWhen(workshop.start, workshop.end)));
      expect(text).toContain(longDate(day));
      expect(text).toContain(zone);
      expect(text).toContain(
        plain(`${formatPrice(workshop.price, currency)} ${currency}`),
      );
    },
  );

  vitest.each([
    ['USD', '$65.00 USD'],
    ['EUR', '€65.00 EUR'],
    ['GBP', '£65.00 GBP'],
  ])('shows %s as %s', (currency, expected) => {
    const workshop = workshopOf({
      zone: 'America/Los_Angeles',
      start: '2027-01-23T12:00:00',
      currency,
    });
    const view = workshopBlockView(workshop, unknownPlaces, open(workshop));
    expect(plain(view.price)).toBe(expected);
    expect(view.earlyBird).toBeUndefined();
  });

  vitest('says in words that the address is to be confirmed', () => {
    const workshop = {
      ...workshopOf({ zone: 'Asia/Tokyo', start: '2027-01-23T12:00:00' }),
      venue: { name: 'Hall', address: 'to be confirmed' },
    };
    expect(
      workshopBlockView(workshop, unknownPlaces, open(workshop)).venue,
    ).toBe('Hall, address to be confirmed');
  });
});

describe('the early-bird sentences around the deadline', () => {
  const workshop = workshopOf({
    zone: 'America/Los_Angeles',
    start: '2027-01-23T12:00:00',
    deadline: '2026-12-31T23:59:59',
  });
  const deadline = workshop.earlyBird?.deadline;
  if (!hasEarlyBird(workshop) || !deadline) throw new Error('no early bird');
  const at = (offset: number) =>
    new Date(deadline.epoch * 1000 + offset * 1000);

  const earlyView = (offset: number) =>
    workshopBlockView(workshop, unknownPlaces, at(offset));

  vitest.each([
    ['one second before', -1],
    ['at the deadline', 0],
  ])(
    '%s the deadline the early price shows with both prices',
    (_name, offset) => {
      const view = earlyView(offset);
      expect(plain(view.price)).toBe('$65.00 USD');
      expect(view.earlyBird).toContain('$50.00 USD');
      expect(plain(orEmpty(view.earlyBird))).toBe(
        plain(
          `Early-bird price $50.00 USD until ${formatInstant(deadline)}, then $65.00 USD.`,
        ),
      );
      expect(plain(orEmpty(view.earlyBird))).toContain('PST');
      expect(view.priceNote).toBe('The checkout shows the final price.');
    },
  );

  vitest.each([
    ['one second after', 1],
    ['a week after', 7 * 86_400],
  ])(
    '%s the deadline the page still states both prices and the deadline',
    (_name, offset) => {
      const view = earlyView(offset);
      expect(plain(view.price)).toBe('$65.00 USD');
      expect(plain(orEmpty(view.earlyBird))).toBe(
        plain(
          `Early-bird price $50.00 USD until ${formatInstant(deadline)}, then $65.00 USD.`,
        ),
      );
      expect(view.priceNote).toBe('The checkout shows the final price.');
    },
  );

  vitest.each([
    ['one second before', -1, '$50.00 USD'],
    ['at the deadline', 0, '$50.00 USD'],
    ['one second after', 1, '$65.00 USD'],
    ['a week after', 7 * 86_400, '$65.00 USD'],
  ])(
    '%s the deadline the page leads with what the buyer pays today: %s',
    (_name, offset, today) => {
      expect(plain(earlyView(offset).payToday)).toBe(today);
    },
  );
});

describe('the availability wording', () => {
  const base = { zone: 'Asia/Tokyo', start: '2027-01-23T12:00:00' };
  const textFor = (
    status: string,
    places: ReturnType<typeof knownPlaces>,
    now?: Date,
  ) => {
    const workshop = workshopOf({ ...base, status });
    return workshopBlockView(workshop, places, now ?? open(workshop)).state;
  };

  vitest.each([
    ['on-sale', unknownPlaces, 'Limited places'],
    ['on-sale', knownPlaces(50, 0), 'Limited places'],
    ['on-sale', knownPlaces(50, 40), '10 places left'],
    ['on-sale', knownPlaces(50, 49), '1 place left'],
    ['on-sale', knownPlaces(50, 50), 'Sold out'],
    ['sold-out', unknownPlaces, 'Sold out'],
    ['draft', unknownPlaces, 'Tickets are not on sale yet'],
    ['cancelled', unknownPlaces, 'This workshop is cancelled'],
    ['past', unknownPlaces, 'Ticket sales have closed'],
  ] as const)('%s with %j reads %s', (status, places, wording) => {
    expect(textFor(status, places).text).toBe(wording);
  });

  vitest('closes sales once the workshop has started', () => {
    const workshop = workshopOf({ ...base, status: 'on-sale' });
    const after = new Date(workshop.start.epoch * 1000);
    expect(textFor('on-sale', unknownPlaces, after).text).toBe(
      'Ticket sales have closed',
    );
  });

  test.prop([fc.constantFrom(...statuses), zoneArb, localDateTimeArb])(
    'never says sold out unless the file or a known count says so',
    (status, zone, start) => {
      const workshop = parseWorkshop({ zone, start, status });
      fc.pre(isWorkshop(workshop));
      for (const places of [
        unknownPlaces,
        knownPlaces(undefined, 3),
        knownPlaces(10, -1),
        knownPlaces(10, Number.NaN),
        knownPlaces(0, 0),
      ]) {
        const { text } = workshopBlockView(
          workshop,
          places,
          open(workshop),
        ).state;
        expect(/sold out/i.test(text)).toBe(status === 'sold-out');
      }
    },
  );

  test.prop([
    fc.integer({ min: 11, max: 5000 }),
    fc.integer({ min: 0, max: 5000 }),
  ])('shows no number unless few places are left', (limit, count) => {
    const workshop = workshopOf({ ...base, status: 'on-sale' });
    const left = limit - count;
    fc.pre(left > 10);
    const { text } = workshopBlockView(
      workshop,
      knownPlaces(limit, count),
      open(workshop),
    ).state;
    expect(text).toBe('Limited places');
  });

  test.prop([fc.integer({ min: 1, max: 10 }), fc.integer({ min: 0, max: 99 })])(
    'shows the count when it is known and small',
    (left, taken) => {
      const workshop = workshopOf({ ...base, status: 'on-sale' });
      const { state } = {
        state: workshopBlockView(
          workshop,
          knownPlaces(taken + left, taken),
          open(workshop),
        ).state,
      };
      expect(state.text).toBe(placesLeft(left));
    },
  );

  vitest(
    'every kind has wording and none says a count it was not given',
    () => {
      expect(availabilityText({ kind: 'on-sale', places: 'plenty' })).toBe(
        'Limited places',
      );
      expect(availabilityText({ kind: 'on-sale', places: 'unknown' })).toBe(
        'Limited places',
      );
    },
  );
});
