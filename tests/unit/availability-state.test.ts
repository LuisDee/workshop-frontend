import { describe, expect, test as vitest } from 'vitest';
import { test, fc } from '@fast-check/vitest';
import { statuses } from '../../src/lib/content-schema';
import {
  availability,
  knownPlaces,
  unknownPlaces,
  type Places,
} from '../../src/lib/availability';
import {
  addDays,
  isWorkshop,
  januaryTransitions,
  localTime,
  localDateTimeArb,
  parseWorkshop,
  zoneArb,
} from './support/workshops';

const SECOND = 1000;
const DAY = 86_400_000;
const YEAR = 366 * DAY;

const workshopWith = (allowed: readonly (typeof statuses)[number][]) =>
  fc
    .tuple(zoneArb, localDateTimeArb, fc.constantFrom(...allowed))
    .map(([zone, start, status]) => ({
      status,
      workshop: parseWorkshop({ zone, start, status }),
    }))
    .filter((c): c is typeof c & { workshop: NonNullable<typeof c.workshop> } =>
      isWorkshop(c.workshop),
    );

const placesArb = fc.oneof(
  fc.constant(unknownPlaces),
  fc
    .tuple(fc.integer({ min: 1, max: 500 }), fc.integer({ min: 0, max: 800 }))
    .map(([limit, count]) => knownPlaces(limit, count)),
);

const plenty = knownPlaces(50, 0);

describe('availability by status', () => {
  test.prop([
    workshopWith(['draft', 'cancelled']),
    placesArb,
    fc.integer({ min: -YEAR, max: YEAR }),
  ])(
    'a draft or cancelled workshop says so at any time with any places',
    ({ workshop, status }, places, offset) => {
      const now = new Date(workshop.start.epoch * SECOND + offset);
      expect(availability({ workshop, places }, now)).toEqual({ kind: status });
    },
  );

  test.prop([
    workshopWith(['past']),
    placesArb,
    fc.integer({ min: 0, max: YEAR }),
  ])(
    'a past workshop is closed even before its start',
    ({ workshop }, places, before) => {
      const now = new Date(workshop.start.epoch * SECOND - before);
      expect(availability({ workshop, places }, now)).toEqual({
        kind: 'closed',
      });
    },
  );

  test.prop([
    workshopWith(['sold-out']),
    placesArb,
    fc.integer({ min: 1, max: YEAR }),
  ])(
    'a sold-out workshop is sold out before its start whatever the places say',
    ({ workshop }, places, before) => {
      const now = new Date(workshop.start.epoch * SECOND - before);
      expect(availability({ workshop, places }, now)).toEqual({
        kind: 'sold-out',
      });
    },
  );
});

describe('availability around the start in any zone', () => {
  test.prop([workshopWith(['on-sale', 'sold-out']), placesArb])(
    'sales are closed from the start instant on',
    ({ workshop }, places) => {
      const start = workshop.start.epoch * SECOND;
      for (const ms of [start, start + 1, start + SECOND, start + YEAR]) {
        expect(availability({ workshop, places }, new Date(ms))).toEqual({
          kind: 'closed',
        });
      }
    },
  );

  test.prop([workshopWith(['on-sale']), fc.integer({ min: 1, max: 365 })])(
    'an on-sale workshop with plenty of places stays on sale until the start',
    ({ workshop }, days) => {
      const start = workshop.start.epoch * SECOND;
      const state = { workshop, places: plenty };
      expect(availability(state, new Date(start - 1))).toEqual({
        kind: 'on-sale',
        places: 'plenty',
      });
      expect(availability(state, new Date(start - days * DAY))).toEqual({
        kind: 'on-sale',
        places: 'plenty',
      });
    },
  );

  test.prop([workshopWith(['on-sale']), placesArb])(
    'one millisecond before the start the workshop is not closed',
    ({ workshop }, places) => {
      const now = new Date(workshop.start.epoch * SECOND - 1);
      expect(availability({ workshop, places }, now).kind).not.toBe('closed');
    },
  );
});

describe('availability by places', () => {
  const heels = parseWorkshop({
    zone: 'America/Los_Angeles',
    start: '2027-01-23T12:00:00',
  });
  if (heels === undefined) {
    throw new Error('fixture workshop is invalid');
  }
  const open = (places: Places) =>
    availability({ workshop: heels, places }, new Date('2027-01-01T00:00:00Z'));

  vitest.each([
    [50, 0, { kind: 'on-sale', places: 'plenty' }],
    [50, 39, { kind: 'on-sale', places: 'plenty' }],
    [50, 40, { kind: 'few-left', left: 10 }],
    [50, 41, { kind: 'few-left', left: 9 }],
    [50, 49, { kind: 'few-left', left: 1 }],
    [50, 50, { kind: 'sold-out' }],
    [50, 51, { kind: 'sold-out' }],
    [50, 5000, { kind: 'sold-out' }],
    [10, 0, { kind: 'few-left', left: 10 }],
    [11, 0, { kind: 'on-sale', places: 'plenty' }],
    [1, 0, { kind: 'few-left', left: 1 }],
    [1, 1, { kind: 'sold-out' }],
  ])('limit %i with count %i is %j', (limit, count, expected) => {
    expect(open(knownPlaces(limit, count))).toEqual(expected);
  });

  const limitArb = fc.integer({ min: 1, max: 5000 });

  test.prop([limitArb, fc.integer({ min: 0, max: 3000 })])(
    'no place left, or fewer, is sold out',
    (limit, over) => {
      expect(open(knownPlaces(limit, limit + over))).toEqual({
        kind: 'sold-out',
      });
    },
  );

  test.prop([limitArb, fc.integer({ min: 1, max: 10 })])(
    'one to ten places left is few left with that number',
    (limit, left) => {
      fc.pre(left <= limit);
      expect(open(knownPlaces(limit, limit - left))).toEqual({
        kind: 'few-left',
        left,
      });
    },
  );

  test.prop([
    fc.integer({ min: 0, max: 5000 }),
    fc.integer({ min: 11, max: 5000 }),
  ])('eleven or more places left is on sale with plenty', (count, left) => {
    expect(open(knownPlaces(count + left, count))).toEqual({
      kind: 'on-sale',
      places: 'plenty',
    });
  });

  vitest('unknown places are on sale with limited places and no number', () => {
    const result = open(unknownPlaces);
    expect(result).toEqual({ kind: 'on-sale', places: 'unknown' });
    expect(JSON.stringify(result)).not.toMatch(/\d/);
  });

  test.prop([workshopWith(['on-sale']), fc.integer({ min: 1, max: 365 })])(
    'unknown places are never sold out, never few left and never carry a number',
    ({ workshop }, days) => {
      const now = new Date(workshop.start.epoch * SECOND - days * DAY);
      expect(availability({ workshop, places: unknownPlaces }, now)).toEqual({
        kind: 'on-sale',
        places: 'unknown',
      });
    },
  );

  test.prop([fc.anything()])(
    'a value that is not a whole number never makes known places',
    (junk) => {
      fc.pre(!Number.isSafeInteger(junk));
      expect(knownPlaces(junk, 3)).toEqual(unknownPlaces);
      expect(knownPlaces(50, junk)).toEqual(unknownPlaces);
    },
  );

  vitest.each([
    [Number.NaN, 0],
    [50, Number.NaN],
    [-1, 0],
    [50, -1],
    [0, 0],
    [0, 5],
    [50.5, 0],
    [50, 0.5],
    [Infinity, 0],
    [50, Infinity],
    [-Infinity, 0],
    ['50', 0],
    [50, '0'],
    [null, 0],
    [50, undefined],
    [Number.MAX_SAFE_INTEGER + 1, 0],
    [50, Number.MAX_SAFE_INTEGER + 1],
  ])('knownPlaces(%j, %j) is unknown', (limit, count) => {
    expect(knownPlaces(limit, count)).toEqual({ kind: 'unknown' });
  });

  vitest(
    'knownPlaces keeps whole non-negative numbers with a positive limit',
    () => {
      expect(knownPlaces(50, 0)).toEqual({
        kind: 'known',
        limit: 50,
        count: 0,
      });
      expect(knownPlaces(1, 1)).toEqual({ kind: 'known', limit: 1, count: 1 });
      expect(
        knownPlaces(Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER),
      ).toEqual({
        kind: 'known',
        limit: Number.MAX_SAFE_INTEGER,
        count: Number.MAX_SAFE_INTEGER,
      });
    },
  );
});

describe('availability for the beginner heels workshop', () => {
  const heels = parseWorkshop({
    zone: 'America/Los_Angeles',
    start: '2027-01-23T12:00:00',
  });
  if (heels === undefined) {
    throw new Error('fixture workshop is invalid');
  }

  vitest.each([
    ['2027-01-23T19:59:59Z', { kind: 'on-sale', places: 'plenty' }],
    ['2027-01-23T20:00:00Z', { kind: 'closed' }],
    ['2027-01-23T20:00:01Z', { kind: 'closed' }],
  ])('on sale at %s is %j', (now, expected) => {
    expect(
      availability({ workshop: heels, places: plenty }, new Date(now)),
    ).toEqual(expected);
  });
});

describe('availability where a zone changes offset in January', () => {
  const transitions = januaryTransitions();

  vitest('some zone changes offset in a January between 2010 and 2030', () => {
    expect(transitions.length).toBeGreaterThan(0);
  });

  vitest(
    'a start built on each transition closes sales at that instant',
    () => {
      let checked = 0;
      for (const { zone, epochSeconds } of transitions) {
        for (const instant of [epochSeconds - 1, epochSeconds]) {
          const start = localTime(instant * SECOND, zone);
          const workshop = parseWorkshop({
            zone,
            start,
            end: addDays(start, 1),
          });
          if (workshop?.start.epoch !== instant) {
            continue;
          }
          checked++;
          const state = { workshop, places: plenty };
          expect(availability(state, new Date(instant * SECOND - 1)).kind).toBe(
            'on-sale',
          );
          expect(availability(state, new Date(instant * SECOND)).kind).toBe(
            'closed',
          );
        }
      }
      expect(checked).toBeGreaterThan(0);
    },
  );
});
