import { Temporal } from 'temporal-polyfill';
import { fc } from '@fast-check/vitest';
import {
  currencies,
  workshopSchema,
  type Workshop,
} from '../../../src/lib/content-schema';

export const fixedZones = [
  'Asia/Kolkata',
  'Asia/Kathmandu',
  'Australia/Lord_Howe',
  'America/Los_Angeles',
  'Pacific/Auckland',
];

export const zones: string[] = [
  ...new Set([...Intl.supportedValuesOf('timeZone'), ...fixedZones]),
];

export const zoneArb = fc.constantFrom(...zones);
export const currencyArb = fc.constantFrom(...currencies);

export function localTime(epochMs: number, zone: string): string {
  return Temporal.Instant.fromEpochMilliseconds(epochMs)
    .toZonedDateTimeISO(zone)
    .toPlainDateTime()
    .toString({ smallestUnit: 'second' });
}

export const localDateTimeArb = fc
  .record({
    year: fc.integer({ min: 2020, max: 2035 }),
    month: fc.integer({ min: 1, max: 12 }),
    day: fc.integer({ min: 1, max: 28 }),
    hour: fc.integer({ min: 0, max: 23 }),
    minute: fc.integer({ min: 0, max: 59 }),
    second: fc.integer({ min: 0, max: 59 }),
  })
  .map((f) =>
    Temporal.PlainDateTime.from(f).toString({ smallestUnit: 'second' }),
  );

export function addDays(local: string, days: number): string {
  return Temporal.PlainDateTime.from(local)
    .add({ days })
    .toString({ smallestUnit: 'second' });
}

export interface Overrides {
  title?: string;
  zone: string;
  start: string;
  end?: string;
  deadline?: string;
  price?: number;
  earlyPrice?: number;
  currency?: string;
  status?: string;
}

export function parseWorkshop(o: Overrides): Workshop | undefined {
  const { zone } = o;
  const result = workshopSchema.safeParse({
    slug: 'sample',
    title: o.title ?? 'Sample',
    hosts: ['Host'],
    start: { at: o.start, zone },
    end: { at: o.end ?? addDays(o.start, 1), zone },
    venue: { name: 'Hall', address: '1 Example Street' },
    price: o.price ?? 6500,
    currency: o.currency ?? 'USD',
    ...(o.deadline === undefined
      ? {}
      : {
          earlyBird: {
            price: o.earlyPrice ?? 5000,
            deadline: { at: o.deadline, zone },
          },
        }),
    intro: {
      heading: 'Heading',
      lead: 'A lead.',
      highlights: [{ title: 'A point', description: 'Described.' }],
      closing: 'A closing line.',
    },
    whatToExpect: [{ title: 'Warm up', description: 'Get ready to move.' }],
    tone: 'Calm',
    capacity: 50,
    stripeLookupKey: 'sample',
    status: o.status ?? 'on-sale',
  });
  return result.success ? result.data : undefined;
}

export interface Transition {
  zone: string;
  epochSeconds: number;
}

export function januaryTransitions(): Transition[] {
  const found: Transition[] = [];
  for (const zone of zones) {
    for (let year = 2010; year <= 2030; year++) {
      const from = Temporal.ZonedDateTime.from({
        year,
        month: 1,
        day: 1,
        timeZone: zone,
      });
      const until = from.add({ months: 1 });
      let next = from.getTimeZoneTransition('next');
      while (next && Temporal.ZonedDateTime.compare(next, until) < 0) {
        found.push({ zone, epochSeconds: next.epochMilliseconds / 1000 });
        next = next.getTimeZoneTransition('next');
      }
    }
  }
  return found;
}

export type EarlyWorkshop = Workshop & {
  earlyBird: NonNullable<Workshop['earlyBird']>;
};

export const hasEarlyBird = (w: Workshop | undefined): w is EarlyWorkshop =>
  w?.earlyBird !== undefined;

export const isWorkshop = (w: Workshop | undefined): w is Workshop =>
  w !== undefined;
