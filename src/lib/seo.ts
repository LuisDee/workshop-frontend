import { Temporal } from 'temporal-polyfill';
import type { Instant, Site, Workshop } from './content-schema';
import { LOCALE } from './locale';
import { formatPrice, priceAt } from './price';
import { formatWhen } from './when';

export const SHARE_IMAGE = { path: '/og.png', width: 1200, height: 630 };

type EventStatus = 'EventScheduled' | 'EventCancelled';
type OfferAvailability = 'PreOrder' | 'InStock' | 'SoldOut';

const SCHEMA = 'https://schema.org/';

const statusSchema: Record<
  Workshop['status'],
  { eventStatus: EventStatus; availability: OfferAvailability }
> = {
  draft: { eventStatus: 'EventScheduled', availability: 'PreOrder' },
  'on-sale': { eventStatus: 'EventScheduled', availability: 'InStock' },
  'sold-out': { eventStatus: 'EventScheduled', availability: 'SoldOut' },
  past: { eventStatus: 'EventScheduled', availability: 'SoldOut' },
  cancelled: { eventStatus: 'EventCancelled', availability: 'SoldOut' },
};

export interface SeoInput {
  workshop: Workshop;
  site: Site;
  siteUrl: URL | string;
  now: Date;
}

export function isoWithOffset(instant: Instant): string {
  return Temporal.Instant.fromEpochMilliseconds(instant.epoch * 1000)
    .toZonedDateTimeISO(instant.zone)
    .toString({ timeZoneName: 'never', smallestUnit: 'second' });
}

export function decimalPrice(minorUnits: number, currency: string): string {
  const digits =
    new Intl.NumberFormat(LOCALE, {
      style: 'currency',
      currency,
    }).resolvedOptions().maximumFractionDigits ?? 2;
  return (minorUnits / 10 ** digits).toFixed(digits);
}

const pageUrl = (siteUrl: URL | string) => new URL('/', siteUrl).href;
const shareImageUrl = (siteUrl: URL | string) =>
  new URL(SHARE_IMAGE.path, siteUrl).href;

export const pageTitle = (title: string, siteName: string): string =>
  `${title} | ${siteName}`;

export function description(
  { workshop, now }: SeoInput,
  tier?: 'early' | 'standard',
): string {
  const hosts = new Intl.ListFormat(LOCALE).format(workshop.hosts);
  const quote = priceAt(workshop, now, tier);
  return `${workshop.title} with ${hosts}. ${formatWhen(workshop.start, workshop.end)} at ${workshop.venue.name}. ${formatPrice(quote.amount, quote.currency)}. ${workshop.tone}.`;
}

export function eventJsonLd(input: SeoInput, tier?: 'early' | 'standard') {
  const { workshop, siteUrl, now } = input;
  const quote = priceAt(workshop, now, tier);
  const { eventStatus, availability } = statusSchema[workshop.status];
  return {
    '@context': 'https://schema.org',
    '@type': 'Event',
    name: workshop.title,
    description: description(input, tier),
    startDate: isoWithOffset(workshop.start),
    endDate: isoWithOffset(workshop.end),
    eventStatus: `${SCHEMA}${eventStatus}`,
    eventAttendanceMode: `${SCHEMA}OfflineEventAttendanceMode`,
    location: {
      '@type': 'Place',
      name: workshop.venue.name,
      address:
        workshop.venue.country === undefined
          ? workshop.venue.address
          : `${workshop.venue.address}, ${workshop.venue.country}`,
    },
    organizer: workshop.hosts.map((name) => ({ '@type': 'Person', name })),
    image: [shareImageUrl(siteUrl)],
    offers: {
      '@type': 'Offer',
      price: decimalPrice(quote.amount, quote.currency),
      priceCurrency: quote.currency,
      availability: `${SCHEMA}${availability}`,
      url: pageUrl(siteUrl),
      ...(quote.tier === 'early' && {
        validThrough: isoWithOffset(quote.deadline),
      }),
    },
  };
}

export function serializeJsonLd(data: object): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

export interface HeadTags {
  title: string;
  description: string;
  canonical: string;
  meta: { name?: string; property?: string; content: string }[];
}

export function headTags(input: SeoInput): HeadTags {
  const { workshop, site, siteUrl } = input;
  const text = description(input);
  const canonical = pageUrl(siteUrl);
  const image = shareImageUrl(siteUrl);
  const fullTitle = pageTitle(workshop.title, site.name);
  return {
    title: workshop.title,
    description: text,
    canonical,
    meta: [
      { name: 'description', content: text },
      { property: 'og:type', content: 'website' },
      { property: 'og:site_name', content: site.name },
      { property: 'og:title', content: fullTitle },
      { property: 'og:description', content: text },
      { property: 'og:url', content: canonical },
      { property: 'og:image', content: image },
      { property: 'og:image:width', content: String(SHARE_IMAGE.width) },
      { property: 'og:image:height', content: String(SHARE_IMAGE.height) },
      { property: 'og:image:alt', content: workshop.title },
      { name: 'twitter:card', content: 'summary_large_image' },
      { name: 'twitter:title', content: fullTitle },
      { name: 'twitter:description', content: text },
      { name: 'twitter:image', content: image },
    ],
  };
}
