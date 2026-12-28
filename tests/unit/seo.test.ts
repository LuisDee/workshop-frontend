import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { Temporal } from 'temporal-polyfill';
import {
  siteSchema,
  statuses,
  type Workshop,
} from '../../src/lib/content-schema';
import {
  decimalPrice,
  eventJsonLd,
  headTags,
  pageTitle,
  serializeJsonLd,
  type SeoInput,
} from '../../src/lib/seo';
import { formatWhen } from '../../src/lib/when';
import { isWorkshop, parseWorkshop } from './support/workshops';

const site = siteSchema.parse({
  ...(JSON.parse(
    readFileSync(
      new URL('../../src/content/site.json', import.meta.url),
      'utf8',
    ),
  ) as object),
  name: 'Sample site',
  url: 'https://example.test',
});

const zone = 'America/Los_Angeles';

function workshopWith(
  overrides: Partial<Parameters<typeof parseWorkshop>[0]> = {},
  withEarlyBird = true,
): Workshop {
  const workshop = parseWorkshop({
    zone,
    start: '2027-01-23T12:00:00',
    end: '2027-01-23T16:00:00',
    ...(withEarlyBird && { deadline: '2026-12-31T23:59:59' }),
    earlyPrice: 5000,
    price: 6500,
    ...overrides,
  });
  if (!isWorkshop(workshop)) throw new Error('fixture workshop is invalid');
  return workshop;
}

const input = (workshop: Workshop, now: Date): SeoInput => ({
  workshop,
  site,
  siteUrl: site.url,
  now,
});

const at = (epochSeconds: number) => new Date(epochSeconds * 1000);
const epochOf = (iso: string) =>
  Temporal.ZonedDateTime.from(`${iso}[${zone}]`).epochMilliseconds / 1000;

describe('the offer follows the clock', () => {
  const workshop = workshopWith();
  const deadline = workshop.earlyBird?.deadline.epoch ?? 0;

  test('one second before the deadline it is the early price, valid through the deadline', () => {
    const { offers } = eventJsonLd(input(workshop, at(deadline - 1)));
    expect(offers.price).toBe('50.00');
    expect(offers.priceCurrency).toBe('USD');
    expect(epochOf(offers.validThrough ?? '')).toBe(deadline);
  });

  test('at the deadline second the early price still holds', () => {
    const { offers } = eventJsonLd(input(workshop, at(deadline)));
    expect(offers.price).toBe('50.00');
  });

  test('one second after the deadline it is the standard price with no end date', () => {
    const { offers } = eventJsonLd(input(workshop, at(deadline + 1)));
    expect(offers.price).toBe('65.00');
    expect(offers).not.toHaveProperty('validThrough');
  });

  test('a workshop with no early bird never carries a validThrough', () => {
    const plain = workshopWith({}, false);
    const { offers } = eventJsonLd(input(plain, at(deadline - 1)));
    expect(offers.price).toBe('65.00');
    expect(offers).not.toHaveProperty('validThrough');
  });

  test('the description quotes the price a buyer would pay then', () => {
    const before = headTags(input(workshop, at(deadline - 1))).description;
    const after = headTags(input(workshop, at(deadline + 1))).description;
    expect(before).toContain('$50.00');
    expect(before).not.toContain('$65.00');
    expect(after).toContain('$65.00');
    expect(after).not.toContain('$50.00');
  });
});

describe('every status says what a crawler should believe', () => {
  const rows = [
    ['draft', 'EventScheduled', 'PreOrder'],
    ['on-sale', 'EventScheduled', 'InStock'],
    ['sold-out', 'EventScheduled', 'SoldOut'],
    ['past', 'EventScheduled', 'SoldOut'],
    ['cancelled', 'EventCancelled', 'SoldOut'],
  ] as const;

  test('the table covers every status', () => {
    expect(rows.map(([status]) => status)).toEqual([...statuses]);
  });

  test.each(rows)('%s', (status, eventStatus, availability) => {
    const workshop = workshopWith({ status });
    const json = eventJsonLd(input(workshop, at(0)));
    expect(json.eventStatus).toBe(`https://schema.org/${eventStatus}`);
    expect(json.offers.availability).toBe(`https://schema.org/${availability}`);
  });
});

describe('start and end are the content instants with the zone offset', () => {
  test('a winter event carries the winter offset and the same instants', () => {
    const workshop = workshopWith();
    const json = eventJsonLd(input(workshop, at(0)));
    expect(json.startDate).toMatch(/-08:00$/);
    expect(Temporal.Instant.from(json.startDate).epochMilliseconds / 1000).toBe(
      workshop.start.epoch,
    );
    expect(Temporal.Instant.from(json.endDate).epochMilliseconds / 1000).toBe(
      workshop.end.epoch,
    );
  });

  test('an event that crosses the spring clock change has a different offset at each end', () => {
    const workshop = workshopWith(
      { start: '2027-03-14T00:30:00', end: '2027-03-14T05:00:00' },
      false,
    );
    const json = eventJsonLd(input(workshop, at(0)));
    expect(json.startDate.endsWith('-08:00')).toBe(true);
    expect(json.endDate.endsWith('-07:00')).toBe(true);
    expect(Temporal.Instant.from(json.startDate).epochMilliseconds / 1000).toBe(
      workshop.start.epoch,
    );
    expect(Temporal.Instant.from(json.endDate).epochMilliseconds / 1000).toBe(
      workshop.end.epoch,
    );
  });

  test('a zone with a half hour offset keeps it', () => {
    const workshop = workshopWith({ zone: 'Asia/Kolkata' }, false);
    expect(eventJsonLd(input(workshop, at(0))).startDate).toMatch(/\+05:30$/);
  });
});

describe('the output follows the content', () => {
  const base = eventJsonLd(input(workshopWith(), at(0)));

  test('another price changes the offer', () => {
    const json = eventJsonLd(input(workshopWith({ earlyPrice: 4000 }), at(0)));
    expect(json.offers.price).toBe('40.00');
    expect(base.offers.price).toBe('50.00');
  });

  test('another currency changes the offer', () => {
    const json = eventJsonLd(input(workshopWith({ currency: 'EUR' }), at(0)));
    expect(json.offers.priceCurrency).toBe('EUR');
  });

  test('another date changes start and end', () => {
    const json = eventJsonLd(
      input(
        workshopWith({
          start: '2027-02-06T12:00:00',
          end: '2027-02-06T16:00:00',
        }),
        at(0),
      ),
    );
    expect(json.startDate).not.toBe(base.startDate);
    expect(json.endDate).not.toBe(base.endDate);
  });

  test('the name, the venue and the hosts come through', () => {
    const workshop = workshopWith();
    const json = eventJsonLd(input(workshop, at(0)));
    expect(json.name).toBe(workshop.title);
    expect(json.location).toEqual({
      '@type': 'Place',
      name: workshop.venue.name,
      address: workshop.venue.address,
    });
    expect(json.organizer.map((person) => person.name)).toEqual(workshop.hosts);
    expect(json.description).toContain(workshop.venue.name);
  });

  test('the host of the page comes only from the site url', () => {
    const elsewhere = eventJsonLd({
      ...input(workshopWith(), at(0)),
      siteUrl: 'https://other.test',
    });
    expect(elsewhere.offers.url).toBe('https://other.test/');
    expect(elsewhere.image).toEqual(['https://other.test/og.png']);
    expect(base.offers.url).toBe('https://example.test/');
  });
});

describe('head tags', () => {
  const workshop = workshopWith();
  const tags = headTags(input(workshop, at(0)));
  const meta = (key: string) =>
    tags.meta.find((m) => m.name === key || m.property === key)?.content;

  test('the title, canonical, and card tags are absolute and agree', () => {
    expect(tags.title).toBe(workshop.title);
    expect(tags.canonical).toBe('https://example.test/');
    expect(meta('og:url')).toBe(tags.canonical);
    expect(meta('og:image')).toBe('https://example.test/og.png');
    expect(meta('twitter:image')).toBe(meta('og:image'));
    expect(meta('og:image:width')).toBe('1200');
    expect(meta('og:image:height')).toBe('630');
    expect(meta('twitter:card')).toBe('summary_large_image');
    expect(meta('og:title')).toBe('Sample | Sample site');
    expect(meta('twitter:title')).toBe('Sample | Sample site');
    expect(pageTitle('Sample', 'Sample site')).toBe('Sample | Sample site');
    expect(meta('og:description')).toBe(tags.description);
    expect(meta('description')).toBe(tags.description);
  });
});

describe('serialising', () => {
  test('a title that closes the script tag cannot break out of it', () => {
    const text = serializeJsonLd({
      name: '</script><script>alert(1)</script>',
    });
    expect(text).not.toContain('<');
    expect((JSON.parse(text) as { name: string }).name).toBe(
      '</script><script>alert(1)</script>',
    );
  });

  test('prices keep the currency digits', () => {
    expect(decimalPrice(5, 'USD')).toBe('0.05');
    expect(decimalPrice(123456, 'GBP')).toBe('1234.56');
  });
});

describe('the whole output for a known workshop', () => {
  const workshop = workshopWith();
  const now = at(workshop.earlyBird?.deadline.epoch ?? 0);
  const text = `Sample with Host. ${formatWhen(workshop.start, workshop.end)} at Hall. $50.00. Calm.`;

  test('the structured data is exactly this', () => {
    expect(eventJsonLd(input(workshop, now))).toEqual({
      '@context': 'https://schema.org',
      '@type': 'Event',
      name: 'Sample',
      description: text,
      startDate: '2027-01-23T12:00:00-08:00',
      endDate: '2027-01-23T16:00:00-08:00',
      eventStatus: 'https://schema.org/EventScheduled',
      eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
      location: {
        '@type': 'Place',
        name: 'Hall',
        address: '1 Example Street',
      },
      organizer: [{ '@type': 'Person', name: 'Host' }],
      image: ['https://example.test/og.png'],
      offers: {
        '@type': 'Offer',
        price: '50.00',
        priceCurrency: 'USD',
        availability: 'https://schema.org/InStock',
        url: 'https://example.test/',
        validThrough: '2026-12-31T23:59:59-08:00',
      },
    });
  });

  test('the head tags are exactly these', () => {
    expect(headTags(input(workshop, now))).toEqual({
      title: 'Sample',
      description: text,
      canonical: 'https://example.test/',
      meta: [
        { name: 'description', content: text },
        { property: 'og:type', content: 'website' },
        { property: 'og:site_name', content: 'Sample site' },
        { property: 'og:title', content: 'Sample | Sample site' },
        { property: 'og:description', content: text },
        { property: 'og:url', content: 'https://example.test/' },
        { property: 'og:image', content: 'https://example.test/og.png' },
        { property: 'og:image:width', content: '1200' },
        { property: 'og:image:height', content: '630' },
        { property: 'og:image:alt', content: 'Sample' },
        { name: 'twitter:card', content: 'summary_large_image' },
        { name: 'twitter:title', content: 'Sample | Sample site' },
        { name: 'twitter:description', content: text },
        { name: 'twitter:image', content: 'https://example.test/og.png' },
      ],
    });
  });

  test('a currency with no minor digits prints whole units', () => {
    expect(decimalPrice(500, 'JPY')).toBe('500');
  });
});

test('a full early offer uses standard in the Event even before the deadline', () => {
  const seo = input(
    workshopWith({ status: 'on-sale' }),
    new Date('2026-12-20'),
  );
  const event = eventJsonLd(seo, 'standard');
  expect(event.offers.price).toBe('65.00');
  expect(event.offers.validThrough).toBeUndefined();
  expect(event.description).toContain('$65.00');
  expect(headTags(seo).description).toContain('$50.00');
});
