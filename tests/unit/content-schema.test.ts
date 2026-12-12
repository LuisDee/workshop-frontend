import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { test, fc } from '@fast-check/vitest';
import { ZodError } from 'astro/zod';
import {
  assertUniqueSlugs,
  siteSchema,
  workshopSchema,
} from '../../src/lib/content-schema';

type Path = readonly (string | number)[];
type Json = Record<string, unknown>;

const zone = 'America/Los_Angeles';

const base: Json = {
  slug: 'beginner-heels-workshop',
  title: 'Beginner Heels Workshop',
  hosts: ['Deja', 'Steph'],
  start: { at: '2027-01-23T12:00:00', zone },
  end: { at: '2027-01-23T16:00:00', zone },
  venue: { name: 'Playground LA', address: '1 Example Street, Los Angeles' },
  price: 6500,
  currency: 'USD',
  earlyBird: {
    price: 5000,
    deadline: { at: '2026-12-31T23:59:59', zone },
  },
  whatToExpect: ['Warm up', 'Choreography'],
  tone: 'A community-building environment',
  capacity: 50,
  stripeLookupKey: 'beginner-heels-2027-01-23',
  status: 'on-sale',
};

function edit(source: Json, path: Path, value: unknown): Json {
  const copy = structuredClone(source);
  let node = copy;
  for (const key of path.slice(0, -1)) {
    node = node[key as string] as Json;
  }
  const last = path[path.length - 1] as string;
  if (value === undefined) {
    node = Object.fromEntries(
      Object.entries(node).filter(([key]) => key !== last),
    );
    return path.length === 1 ? node : editParent(copy, path, node);
  }
  node[last] = value;
  return copy;
}

function editParent(copy: Json, path: Path, replacement: Json): Json {
  let node = copy;
  for (const key of path.slice(0, -2)) {
    node = node[key as string] as Json;
  }
  node[path[path.length - 2] as string] = replacement;
  return copy;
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
    name: 'duplicate slugs',
    files: [base, edit(base, ['stripeLookupKey'], 'another-key')],
    path: ['slug'],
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
    status: fc.constantFrom(
      'draft',
      'on-sale',
      'sold-out',
      'past',
      'cancelled',
    ),
    hosts: fc.array(
      fc.string({ minLength: 1, maxLength: 12 }).filter((s) => s.trim() !== ''),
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
      whatToExpect: ['One thing'],
      tone: 'Calm',
      capacity: g.capacity,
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

test.prop([rawWorkshop])(
  'any valid file parses, keeps its facts and round-trips',
  ({ raw, offsetMinutes }) => {
    const parsed = workshopSchema.parse(raw);
    expect(project(parsed)).toEqual(raw);
    expect(workshopSchema.parse(project(parsed))).toEqual(parsed);
    expect(parsed.end.epoch).toBeGreaterThan(parsed.start.epoch);
    if (offsetMinutes !== undefined) {
      const [date, time] = parsed.start.at.split('T') as [string, string];
      const [y, m, d] = date.split('-').map(Number) as [number, number, number];
      const [h, min] = time.split(':').map(Number) as [number, number];
      expect(parsed.start.epoch).toBe(
        Date.UTC(y, m - 1, d, h, min) / 1000 - offsetMinutes * 60,
      );
    }
  },
);

describe('site schema', () => {
  const site = {
    name: 'Workshop',
    contact: {
      email: 'mailto:hello@example.com',
      whatsapp: 'https://wa.me/15555550100',
      instagram: 'https://www.instagram.com/example',
    },
  };

  it('accepts a valid file', () => {
    expect(siteSchema.safeParse(site).success).toBe(true);
  });

  it.each([
    [
      'an email that is not a mailto link',
      ['contact', 'email'],
      'hello@example.com',
    ],
    [
      'a WhatsApp link on another host',
      ['contact', 'whatsapp'],
      'https://example.com/x',
    ],
    [
      'an Instagram link that is not https',
      ['contact', 'instagram'],
      'http://www.instagram.com/x',
    ],
  ] as const)('rejects %s', (_name, path, value) => {
    const result = siteSchema.safeParse(edit(site, path, value));
    expect(result.error?.issues.map((issue) => issue.path)).toEqual([path]);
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
});
