import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { test, fc } from '@fast-check/vitest';
import { ZodError } from 'astro/zod';
import {
  assertUniqueSlugs,
  siteSchema,
  workshopSchema,
} from '../../src/lib/content-schema';

type Path = readonly PropertyKey[];
type Json = Record<string, unknown>;

const zone = 'America/Los_Angeles';

const base: Json = {
  slug: 'beginner-heels-workshop',
  title: 'Beginner Heels Workshop',
  hosts: ['Deja', 'Steph'],
  start: { at: '2027-01-23T12:00:00', zone },
  end: { at: '2027-01-23T16:00:00', zone },
  venue: { name: 'Example Studio', address: '1 Example Street, Los Angeles' },
  price: 6500,
  currency: 'USD',
  earlyBird: {
    price: 5000,
    deadline: { at: '2026-12-31T23:59:59', zone },
  },
  intro: {
    heading: 'Heading',
    lead: 'A lead.',
    highlights: [{ title: 'A point', description: 'Described.' }],
    closing: 'A closing line.',
  },
  whatToExpect: [
    { title: 'Warm up', description: 'Get ready to move.' },
    { title: 'Choreography', description: 'Put it together.' },
  ],
  tone: 'A community-building environment',
  capacity: 50,
  stripeLookupKey: 'beginner-heels-2027-01-23',
  status: 'on-sale',
};

function edit(source: Json, path: Path, value: unknown): Json {
  const [key, ...rest] = path as [string, ...string[]];
  const next =
    rest.length === 0 ? value : edit(source[key] as Json, rest, value);
  const kept = Object.entries(source).filter(([k]) => k !== key);
  return Object.fromEntries(next === undefined ? kept : [...kept, [key, next]]);
}

function failingPaths(files: unknown[]): Path[] {
  const parsed = [];
  for (const file of files) {
    const result = workshopSchema.safeParse(file);
    if (!result.success) {
      return result.error.issues.map((issue) => issue.path);
    }
    parsed.push(result.data);
  }
  try {
    assertUniqueSlugs(parsed);
  } catch (error) {
    if (error instanceof ZodError) {
      return error.issues.map((issue) => issue.path);
    }
    throw error;
  }
  return [];
}

const invalid: { name: string; files: unknown[]; path: Path }[] = [
  {
    name: 'negative price',
    files: [edit(base, ['price'], -1)],
    path: ['price'],
  },
  {
    name: 'fractional price',
    files: [edit(base, ['price'], 6500.5)],
    path: ['price'],
  },
  { name: 'zero price', files: [edit(base, ['price'], 0)], path: ['price'] },
  {
    name: 'unknown currency',
    files: [edit(base, ['currency'], 'XXX')],
    path: ['currency'],
  },
  {
    name: 'early price equal to price',
    files: [edit(base, ['earlyBird', 'price'], 6500)],
    path: ['earlyBird', 'price'],
  },
  {
    name: 'early price above price',
    files: [edit(base, ['earlyBird', 'price'], 7000)],
    path: ['earlyBird', 'price'],
  },
  {
    name: 'deadline without zone',
    files: [edit(base, ['earlyBird', 'deadline', 'zone'], undefined)],
    path: ['earlyBird', 'deadline', 'zone'],
  },
  {
    name: 'deadline as a bare string',
    files: [edit(base, ['earlyBird', 'deadline'], '2026-12-31T23:59:59Z')],
    path: ['earlyBird', 'deadline'],
  },
  {
    name: 'deadline with a UTC offset in the local time',
    files: [
      edit(base, ['earlyBird', 'deadline', 'at'], '2026-12-31T23:59:59-08:00'),
    ],
    path: ['earlyBird', 'deadline', 'at'],
  },
  {
    name: 'deadline after start',
    files: [edit(base, ['earlyBird', 'deadline', 'at'], '2027-01-23T12:00:01')],
    path: ['earlyBird', 'deadline'],
  },
  {
    name: 'end before start',
    files: [edit(base, ['end', 'at'], '2027-01-23T11:00:00')],
    path: ['end'],
  },
  {
    name: 'end equal to start',
    files: [edit(base, ['end', 'at'], '2027-01-23T12:00:00')],
    path: ['end'],
  },
  {
    name: 'zero capacity',
    files: [edit(base, ['capacity'], 0)],
    path: ['capacity'],
  },
  { name: 'empty hosts', files: [edit(base, ['hosts'], [])], path: ['hosts'] },
  {
    name: 'an intro with no highlights',
    files: [edit(base, ['intro', 'highlights'], [])],
    path: ['intro', 'highlights'],
  },
  {
    name: 'an intro with no heading',
    files: [edit(base, ['intro', 'heading'], '')],
    path: ['intro', 'heading'],
  },
  {
    name: 'no intro',
    files: [edit(base, ['intro'], undefined)],
    path: ['intro'],
  },
  {
    name: 'duplicate slugs',
    files: [base, edit(base, ['stripeLookupKey'], 'another-key')],
    path: ['slug'],
  },
  {
    name: 'duplicate lookup keys',
    files: [base, edit(base, ['slug'], 'another-workshop')],
    path: ['stripeLookupKey'],
  },
  {
    name: 'lookup key with spaces',
    files: [edit(base, ['stripeLookupKey'], 'beginner heels 2027')],
    path: ['stripeLookupKey'],
  },
  {
    name: 'unknown status',
    files: [edit(base, ['status'], 'open')],
    path: ['status'],
  },
  {
    name: 'address to be confirmed while on sale',
    files: [edit(base, ['venue', 'address'], 'to be confirmed')],
    path: ['venue', 'address'],
  },
  {
    name: 'start at a local time that does not exist',
    files: [edit(base, ['start', 'at'], '2027-03-14T02:30:00')],
    path: ['start', 'at'],
  },
  {
    name: 'start at a local time that happens twice',
    files: [edit(base, ['start', 'at'], '2027-11-07T01:30:00')],
    path: ['start', 'at'],
  },
  {
    name: 'start in a zone that does not exist',
    files: [edit(base, ['start', 'zone'], 'Mars/Olympus_Mons')],
    path: ['start', 'zone'],
  },
  {
    name: 'start in a UTC offset instead of a zone',
    files: [edit(base, ['start', 'zone'], '-08:00')],
    path: ['start', 'zone'],
  },
  {
    name: 'unknown key',
    files: [{ ...base, discount: 10 }],
    path: [],
  },
];

describe('workshop schema rejects a wrong file on the field that is wrong', () => {
  it.each(invalid)('$name', ({ files, path }) => {
    expect(failingPaths(files)).toEqual([path]);
  });
});

function failingIssues(files: unknown[]) {
  const parsed = [];
  for (const file of files) {
    const result = workshopSchema.safeParse(file);
    if (!result.success) {
      return result.error.issues.map((i) => ({
        path: i.path,
        message: i.message,
      }));
    }
    parsed.push(result.data);
  }
  try {
    assertUniqueSlugs(parsed);
  } catch (error) {
    if (error instanceof ZodError) {
      return error.issues.map((i) => ({ path: i.path, message: i.message }));
    }
    throw error;
  }
  return [];
}

const withStart = (at: unknown) => edit(base, ['start', 'at'], at);
const withSlug = (slug: unknown) => edit(base, ['slug'], slug);

const messages: {
  name: string;
  files: unknown[];
  path: Path;
  message: string;
}[] = [
  {
    name: 'a date-time with an offset',
    files: [withStart('2027-01-23T12:00:00-08:00')],
    path: ['start', 'at'],
    message: 'use a local date-time with no offset',
  },
  {
    name: 'a date-time with text before it',
    files: [withStart('x2027-01-23T12:00:00')],
    path: ['start', 'at'],
    message: 'use a local date-time with no offset',
  },
  {
    name: 'a date-time with text after it',
    files: [withStart('2027-01-23T12:00:00x')],
    path: ['start', 'at'],
    message: 'use a local date-time with no offset',
  },
  {
    name: 'a day that is not on the calendar',
    files: [withStart('2027-02-30T10:00:00')],
    path: ['start', 'at'],
    message: 'not a calendar date-time',
  },
  {
    name: 'a zone that is a positive UTC offset',
    files: [edit(base, ['start', 'zone'], '+05:30')],
    path: ['start', 'zone'],
    message: 'use an IANA zone name, not a UTC offset',
  },
  {
    name: 'a zone that is a negative UTC offset',
    files: [edit(base, ['start', 'zone'], '-08:00')],
    path: ['start', 'zone'],
    message: 'use an IANA zone name, not a UTC offset',
  },
  {
    name: 'an unknown zone',
    files: [edit(base, ['start', 'zone'], 'Mars/Olympus_Mons')],
    path: ['start', 'zone'],
    message: 'unknown IANA zone',
  },
  {
    name: 'a local time that does not exist',
    files: [withStart('2027-03-14T02:30:00')],
    path: ['start', 'at'],
    message: 'this local time does not exist or happens twice in the zone',
  },
  {
    name: 'an end before the start',
    files: [edit(base, ['end', 'at'], '2027-01-23T11:00:00')],
    path: ['end'],
    message: 'end must be after start',
  },
  {
    name: 'an early price equal to the price',
    files: [edit(base, ['earlyBird', 'price'], 6500)],
    path: ['earlyBird', 'price'],
    message: 'early price must be below price',
  },
  {
    name: 'a deadline after the start',
    files: [edit(base, ['earlyBird', 'deadline', 'at'], '2027-01-23T12:00:01')],
    path: ['earlyBird', 'deadline'],
    message: 'deadline must not be after start',
  },
  {
    name: 'an address to be confirmed on sale',
    files: [edit(base, ['venue', 'address'], 'To Be Confirmed')],
    path: ['venue', 'address'],
    message: 'address can be to be confirmed only while draft',
  },
  {
    name: 'a repeated slug',
    files: [base, edit(base, ['stripeLookupKey'], 'another-key')],
    path: ['slug'],
    message: 'duplicate slug "beginner-heels-workshop"',
  },
  {
    name: 'a repeated lookup key',
    files: [base, edit(base, ['slug'], 'another-workshop')],
    path: ['stripeLookupKey'],
    message: 'duplicate stripeLookupKey "beginner-heels-2027-01-23"',
  },
  ...['Bad_Slug', 'Bad', 'a--b', '-ab', 'ab-', 'a b', 'ab\n', '', 'a_b'].map(
    (slug) => ({
      name: `the slug ${JSON.stringify(slug)}`,
      files: [withSlug(slug)],
      path: ['slug'] as Path,
      message: 'use kebab-case',
    }),
  ),
  ...['key with space', 'key!', 'key.1', 'key\n', ''].map((key) => ({
    name: `the lookup key ${JSON.stringify(key)}`,
    files: [edit(base, ['stripeLookupKey'], key)],
    path: ['stripeLookupKey'] as Path,
    message: 'letters, digits, underscore and hyphen only',
  })),
];

describe('workshop schema tells the author what is wrong', () => {
  it.each(messages)('$name', ({ files, path, message }) => {
    expect(failingIssues(files)).toEqual([{ path, message }]);
  });
});

describe('workshop schema accepts', () => {
  it('a valid file', () => {
    expect(failingPaths([base])).toEqual([]);
  });

  it('a deadline in the past', () => {
    const past = edit(
      edit(
        edit(
          edit(base, ['start', 'at'], '2020-01-23T12:00:00'),
          ['end', 'at'],
          '2020-01-23T16:00:00',
        ),
        ['earlyBird', 'deadline', 'at'],
        '2019-12-31T23:59:59',
      ),
      ['status'],
      'past',
    );
    expect(failingPaths([past])).toEqual([]);
  });

  it('a deadline equal to the start', () => {
    const file = edit(
      base,
      ['earlyBird', 'deadline', 'at'],
      '2027-01-23T12:00:00',
    );
    expect(failingPaths([file])).toEqual([]);
  });

  it('an address to be confirmed while draft', () => {
    const file = edit(
      edit(base, ['venue', 'address'], 'to be confirmed'),
      ['status'],
      'draft',
    );
    expect(failingPaths([file])).toEqual([]);
  });

  it('a file with no early bird', () => {
    expect(failingPaths([edit(base, ['earlyBird'], undefined)])).toEqual([]);
  });

  it('a zone name that contains a plus sign', () => {
    const file = edit(base, ['start', 'zone'], 'Etc/GMT+8');
    expect(failingPaths([file])).toEqual([]);
  });

  it('a slug with digits and single hyphens', () => {
    expect(failingPaths([withSlug('a1-b2-c3')])).toEqual([]);
    expect(failingPaths([withSlug('7')])).toEqual([]);
  });

  it('a lookup key with every allowed character', () => {
    const file = edit(base, ['stripeLookupKey'], 'Aa09_-z');
    expect(failingPaths([file])).toEqual([]);
  });

  it('a date-time with no seconds, written back with seconds', () => {
    const parsed = workshopSchema.parse(withStart('2027-01-23T12:00'));
    expect(parsed.start.at).toBe('2027-01-23T12:00:00');
  });

  it('turns the test booking on with ten places when the file says nothing', () => {
    expect(workshopSchema.parse(base).testBooking).toEqual({
      enabled: true,
      limit: 10,
    });
  });

  it('requires the waiver unless the file says otherwise', () => {
    expect(workshopSchema.parse(base).waiverRequired).toBe(true);
    expect(
      workshopSchema.parse(edit(base, ['waiverRequired'], false))
        .waiverRequired,
    ).toBe(false);
  });

  it('offers cards and Cash App Pay unless the file says otherwise', () => {
    expect(workshopSchema.parse(base).paymentMethods).toEqual([
      'card',
      'cashapp',
    ]);
    expect(
      workshopSchema.parse(edit(base, ['paymentMethods'], ['card']))
        .paymentMethods,
    ).toEqual(['card']);
  });

  it.each([
    ['an empty list', []],
    ['an unknown method', ['card', 'wechat_pay']],
    ['a string', 'card'],
  ])('rejects paymentMethods that is %s', (_n, value) => {
    expect(failingPaths([edit(base, ['paymentMethods'], value)])[0]?.[0]).toBe(
      'paymentMethods',
    );
  });

  it('rejects a waiverRequired that is not a boolean', () => {
    expect(failingPaths([edit(base, ['waiverRequired'], 'yes')])).toEqual([
      ['waiverRequired'],
    ]);
  });

  it('text with surrounding spaces, stored trimmed', () => {
    const parsed = workshopSchema.parse(
      edit(base, ['title'], '  Beginner Heels  '),
    );
    expect(parsed.title).toBe('Beginner Heels');
  });

  it('rejects text that is only spaces', () => {
    expect(failingPaths([edit(base, ['title'], '   ')])).toEqual([['title']]);
  });
});

describe('instants', () => {
  it('turns a local time and zone into epoch seconds', () => {
    const parsed = workshopSchema.parse(base);
    expect(parsed.start.epoch).toBe(Date.UTC(2027, 0, 23, 20, 0, 0) / 1000);
    expect(parsed.end.epoch).toBe(Date.UTC(2027, 0, 24, 0, 0, 0) / 1000);
    expect(parsed.earlyBird?.deadline.epoch).toBe(
      Date.UTC(2027, 0, 1, 7, 59, 59) / 1000,
    );
  });

  it('writes only plain data', () => {
    const parsed = workshopSchema.parse(base);
    expect(JSON.parse(JSON.stringify(parsed))).toEqual(parsed);
    expect(parsed.start).toEqual({
      at: '2027-01-23T12:00:00',
      zone,
      epoch: expect.any(Number) as number,
    });
  });
});

const zones = [
  { zone: 'America/Los_Angeles', offsetMinutes: undefined },
  { zone: 'America/New_York', offsetMinutes: undefined },
  { zone: 'Europe/London', offsetMinutes: undefined },
  { zone: 'Australia/Sydney', offsetMinutes: undefined },
  { zone: 'Pacific/Auckland', offsetMinutes: undefined },
  { zone: 'Asia/Tokyo', offsetMinutes: 540 },
  { zone: 'Asia/Kolkata', offsetMinutes: 330 },
] as const;

const two = (n: number) => String(n).padStart(2, '0');
const local = (date: Date, minutesOfDay: number) =>
  `${date.toISOString().slice(0, 10)}T${two(Math.floor(minutesOfDay / 60))}:${two(minutesOfDay % 60)}:00`;

const rawWorkshop = fc
  .record({
    zoneEntry: fc.constantFrom(...zones),
    year: fc.integer({ min: 2020, max: 2030 }),
    month: fc.integer({ min: 1, max: 12 }),
    day: fc.integer({ min: 1, max: 28 }),
    startMinutes: fc.integer({ min: 6 * 60, max: 14 * 60 }),
    lengthMinutes: fc.integer({ min: 1, max: 6 * 60 }),
    daysBefore: fc.integer({ min: 0, max: 400 }),
    deadlineSlack: fc.integer({ min: 0, max: 8 * 60 }),
    price: fc.integer({ min: 2, max: 1_000_000 }),
    earlyShare: fc.double({ min: 0.001, max: 0.999, noNaN: true }),
    withEarlyBird: fc.boolean(),
    currency: fc.constantFrom('USD', 'EUR', 'GBP'),
    capacity: fc.integer({ min: 1, max: 5000 }),
    waiverRequired: fc.boolean(),
    testBooking: fc.record({
      enabled: fc.boolean(),
      limit: fc.integer({ min: 1, max: 100 }),
    }),
    paymentMethods: fc.subarray(['card', 'cashapp'], { minLength: 1 }),
    status: fc.constantFrom(
      'draft',
      'on-sale',
      'sold-out',
      'past',
      'cancelled',
    ),
    hosts: fc.array(
      fc
        .string({ minLength: 1, maxLength: 12 })
        .filter((s) => s === s.trim() && s !== ''),
      {
        minLength: 1,
        maxLength: 3,
      },
    ),
  })
  .map((g) => {
    const day = new Date(Date.UTC(g.year, g.month - 1, g.day));
    const deadlineDay = new Date(day.getTime() - g.daysBefore * 86_400_000);
    const deadlineMinutes =
      g.daysBefore === 0
        ? Math.max(6 * 60, g.startMinutes - g.deadlineSlack)
        : 6 * 60 + g.deadlineSlack;
    const earlyPrice = Math.max(
      1,
      Math.min(g.price - 1, Math.floor(g.price * g.earlyShare)),
    );
    const raw: Json = {
      slug: 'generated-workshop',
      title: 'Generated workshop',
      hosts: g.hosts,
      start: { at: local(day, g.startMinutes), zone: g.zoneEntry.zone },
      end: {
        at: local(day, g.startMinutes + g.lengthMinutes),
        zone: g.zoneEntry.zone,
      },
      venue: { name: 'A studio', address: 'To be decided later' },
      price: g.price,
      currency: g.currency,
      intro: {
        heading: 'Heading',
        lead: 'A lead.',
        highlights: [{ title: 'A point', description: 'Described.' }],
        closing: 'A closing line.',
      },
      whatToExpect: [{ title: 'One thing', description: 'Described.' }],
      tone: 'Calm',
      capacity: g.capacity,
      waiverRequired: g.waiverRequired,
      testBooking: g.testBooking,
      paymentMethods: g.paymentMethods,
      stripeLookupKey: 'generated_key-1',
      status: g.status,
      ...(g.withEarlyBird
        ? {
            earlyBird: {
              price: earlyPrice,
              deadline: {
                at: local(deadlineDay, deadlineMinutes),
                zone: g.zoneEntry.zone,
              },
            },
          }
        : {}),
    };
    return { raw, offsetMinutes: g.zoneEntry.offsetMinutes };
  });

function project(parsed: ReturnType<typeof workshopSchema.parse>): Json {
  const time = ({ at, zone: z }: { at: string; zone: string }) => ({
    at,
    zone: z,
  });
  return {
    ...parsed,
    start: time(parsed.start),
    end: time(parsed.end),
    ...(parsed.earlyBird
      ? {
          earlyBird: {
            price: parsed.earlyBird.price,
            deadline: time(parsed.earlyBird.deadline),
          },
        }
      : {}),
  };
}

const fixedOffsetWorkshop = rawWorkshop
  .filter(({ offsetMinutes }) => offsetMinutes !== undefined)
  .map(({ raw, offsetMinutes }) => ({
    raw,
    offsetMinutes: offsetMinutes ?? 0,
  }));

test.prop([rawWorkshop])(
  'any valid file parses, keeps its facts and round-trips',
  ({ raw }) => {
    const parsed = workshopSchema.parse(raw);
    expect(project(parsed)).toEqual(raw);
    expect(workshopSchema.parse(project(parsed))).toEqual(parsed);
    expect(parsed.end.epoch).toBeGreaterThan(parsed.start.epoch);
  },
);

test.prop([fixedOffsetWorkshop])(
  'a zone with a fixed UTC offset gives the epoch seconds of its wall clock',
  ({ raw, offsetMinutes }) => {
    const parsed = workshopSchema.parse(raw);
    const [date, time] = parsed.start.at.split('T') as [string, string];
    const [y, m, d] = date.split('-').map(Number) as [number, number, number];
    const [h, min] = time.split(':').map(Number) as [number, number];
    expect(parsed.start.epoch).toBe(
      Date.UTC(y, m - 1, d, h, min) / 1000 - offsetMinutes * 60,
    );
  },
);

describe('site schema', () => {
  const steph = {
    name: 'Steph',
    label: 'Steph Smith on Instagram',
    instagram: 'https://www.instagram.com/smithayy_',
  };
  const deja = {
    name: 'Deja',
    label: 'Deja Douglas on Instagram',
    instagram: 'https://www.instagram.com/dejadouglas23',
  };
  const withContact = (changes: Json, hosts: unknown[] = [steph, deja]) => ({
    name: 'Workshop',
    url: 'https://workshop.example',
    themeColor: '#111111',
    contact: {
      emailLabel: 'Contact us',
      hosts,
      ...changes,
    },
  });
  const withInstagram = (instagram: unknown) =>
    withContact({}, [{ ...steph, instagram }, deja]);
  const issuePaths = (input: unknown) =>
    siteSchema.safeParse(input).error?.issues.map((issue) => issue.path);

  it('accepts a valid file', () => {
    expect(siteSchema.safeParse(withContact({})).success).toBe(true);
  });

  it.each([
    ['a whatsapp field', { whatsapp: 'https://wa.me/1' }],
    ['a phone field', { phone: '+1 650 0100' }],
  ])('refuses %s in the contact object', (_name, extra) => {
    const result = siteSchema.safeParse(withContact(extra));
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path)).toEqual([
      ['contact'],
    ]);
  });

  it.each([
    ['a url over http', ['url'], 'http://workshop.example'],
    ['a url with a path', ['url'], 'https://workshop.example/en'],
    ['a url with a trailing slash', ['url'], 'https://workshop.example/'],
    ['a url that is not a url', ['url'], 'workshop.example'],
    ['a short colour', ['themeColor'], '#111'],
    ['a colour name', ['themeColor'], 'black'],
    ['a colour with no hash', ['themeColor'], '111111'],
    ['a colour with a non-hex digit', ['themeColor'], '#11111g'],
  ] as const)('rejects %s', (_name, path, value) => {
    const result = siteSchema.safeParse(edit(withContact({}), path, value));
    expect(result.error?.issues.map((issue) => issue.path)).toEqual([path]);
  });

  it.each([
    [['url'], 'https://workshop.example:8443'],
    [['themeColor'], '#AbC123'],
  ] as const)('accepts %j as %s', (path, value) => {
    expect(
      siteSchema.safeParse(edit(withContact({}), path, value)).success,
    ).toBe(true);
  });

  it('requires the url and the theme colour', () => {
    const rest = { name: 'Workshop', contact: withContact({}).contact };
    const result = siteSchema.safeParse(rest);
    expect(result.error?.issues.map((issue) => issue.path)).toEqual([
      ['url'],
      ['themeColor'],
    ]);
  });

  describe('the Instagram link of a host', () => {
    const path = ['contact', 'hosts', 0, 'instagram'];

    it.each([
      ['without www', 'https://instagram.com/smithayy_'],
      ['with www', 'https://www.instagram.com/smithayy_'],
      ['with dots and digits', 'https://www.instagram.com/dejadouglas.23'],
    ])('accepts a profile link %s', (_name, value) => {
      expect(siteSchema.safeParse(withInstagram(value)).success).toBe(true);
    });

    it.each([
      [
        'a share-tracking igsh parameter',
        'https://www.instagram.com/smithayy_?igsh=abc',
      ],
      [
        'a utm_source parameter',
        'https://www.instagram.com/smithayy_?utm_source=qr',
      ],
      ['an empty query', 'https://www.instagram.com/smithayy_?'],
      ['a fragment', 'https://www.instagram.com/smithayy_#top'],
      ['a trailing slash', 'https://www.instagram.com/smithayy_/'],
      ['an extra path segment', 'https://www.instagram.com/smithayy_/reels'],
      ['no profile', 'https://www.instagram.com/'],
      ['no path at all', 'https://www.instagram.com'],
      ['http', 'http://www.instagram.com/smithayy_'],
      ['a host with a prefix', 'https://evilinstagram.com/smithayy_'],
      ['a host that continues', 'https://instagram.com.evil.com/smithayy_'],
      ['a subdomain', 'https://l.instagram.com/smithayy_'],
      ['credentials in the link', 'https://user@www.instagram.com/smithayy_'],
      ['another host', 'https://example.com/smithayy_'],
      ['a scheme with a prefix', 'nothttps://instagram.com/smithayy_'],
      ['a scheme with a suffix', 'httpsx://instagram.com/smithayy_'],
      ['a handle with a space', 'https://www.instagram.com/smith ayy'],
      ['a handle with an at sign', 'https://www.instagram.com/@smithayy_'],
    ])('rejects %s', (_name, value) => {
      expect(issuePaths(withInstagram(value))).toEqual([path]);
    });

    it('points at the host that has none', () => {
      const bare = { name: deja.name, label: deja.label };
      expect(issuePaths(withContact({}, [steph, bare]))).toEqual([
        ['contact', 'hosts', 1, 'instagram'],
      ]);
    });

    it('rejects a file with no host', () => {
      expect(issuePaths(withContact({}, []))).toEqual([['contact', 'hosts']]);
    });

    it.each(['name', 'label'])('rejects a host with an empty %s', (field) => {
      expect(
        issuePaths(withContact({}, [{ ...steph, [field]: '' }, deja])),
      ).toEqual([['contact', 'hosts', 0, field]]);
    });
  });

  describe('the email address', () => {
    const path = ['contact', 'email'];
    const withEmail = (email: unknown) =>
      withContact({ email, emailIsPlaceholder: false });

    it('is optional, and so is the placeholder flag', () => {
      expect(siteSchema.safeParse(withContact({})).success).toBe(true);
    });

    it('accepts an address', () => {
      expect(
        siteSchema.safeParse(withEmail('mailto:hi.there@sub.example.com'))
          .success,
      ).toBe(true);
    });
    it.each([
      ['no address', 'mailto:'],
      ['a domain with no dot', 'mailto:a@b'],
      ['a domain with a one-letter top level', 'mailto:a@b.c'],
      ['a query part', 'mailto:a@b.co?subject=x'],
      ['a space in the address', 'mailto:a@b.co d'],
      ['two addresses', 'mailto:a@b.co,c@d.co'],
    ])('rejects %s', (_name, value) => {
      const result = siteSchema.safeParse(withEmail(value));
      expect(result.error?.issues.map((issue) => issue.path)).toEqual([path]);
    });

    it.each([
      ['no scheme', 'hello@example.com'],
      ['text before mailto', 'xmailto:a@b.co'],
      ['an https link', 'https://example.com'],
    ])(
      'rejects %s and tells the author to use a mailto link',
      (_name, value) => {
        const result = siteSchema.safeParse(withEmail(value));
        expect(result.error?.issues.map((issue) => issue.message)).toEqual([
          'use a mailto: link',
        ]);
      },
    );

    it('says the address is not valid when mailto: has a bad address', () => {
      const result = siteSchema.safeParse(withEmail('mailto:a@b'));
      expect(result.error?.issues).toHaveLength(1);
      expect(result.error?.issues[0]?.message).toBe(
        'use a valid email address after mailto:',
      );
    });

    it('still requires a label', () => {
      expect(issuePaths(withContact({ emailLabel: '' }))).toEqual([
        ['contact', 'emailLabel'],
      ]);
    });
  });

  it('no longer takes a site-wide Instagram link', () => {
    expect(
      siteSchema.safeParse(
        withContact({ instagram: 'https://www.instagram.com/x' }),
      ).success,
    ).toBe(false);
  });
});

describe('the real content files', () => {
  const root = new URL('../../src/content/', import.meta.url);
  const readJson = (file: URL) =>
    JSON.parse(readFileSync(file, 'utf8')) as unknown;
  const files = readdirSync(new URL('workshops/', root)).filter((f) =>
    f.endsWith('.json'),
  );

  it('has at least one workshop', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it.each(files)('workshops/%s parses', (file) => {
    const result = workshopSchema.safeParse(
      readJson(new URL(`workshops/${file}`, root)),
    );
    expect(result.error?.issues).toBeUndefined();
  });

  it('have unique slugs', () => {
    const parsed = files.map((file) =>
      workshopSchema.parse(readJson(new URL(`workshops/${file}`, root))),
    );
    expect(() => {
      assertUniqueSlugs(parsed);
    }).not.toThrow();
  });

  it('site.json parses', () => {
    const result = siteSchema.safeParse(readJson(new URL('site.json', root)));
    expect(result.error?.issues).toBeUndefined();
  });

  it('site.json links the two hosts to their Instagram profiles', () => {
    const site = readJson(new URL('site.json', root)) as {
      contact: { hosts: { instagram: string }[] };
    };
    expect(site.contact.hosts.map((host) => host.instagram)).toEqual([
      'https://www.instagram.com/smithayy_',
      'https://www.instagram.com/dejadouglas23',
    ]);
  });
});
