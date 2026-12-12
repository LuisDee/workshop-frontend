import { readFileSync } from 'node:fs';
import { describe, expect, test as vitest } from 'vitest';
import { test, fc } from '@fast-check/vitest';
import { Temporal } from 'temporal-polyfill';
import { workshopSchema } from '../../src/lib/content-schema';
import { formatInstant, formatWhen } from '../../src/lib/when';
import {
  isWorkshop,
  localDateTimeArb,
  parseWorkshop,
  zoneArb,
} from './support/workshops';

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

const plain = (text: string) =>
  text.replace(new RegExp('[\u202f\u2009\u00a0]', 'g'), ' ');

const zoneName = /(?: [A-Z]{2,5}|GMT[+-]\d{1,2}(?::\d{2})?)$/;

const parts = (epochMs: number, zone: string) => {
  const t =
    Temporal.Instant.fromEpochMilliseconds(epochMs).toZonedDateTimeISO(zone);
  const hour12 = t.hour % 12 === 0 ? 12 : t.hour % 12;
  return {
    date: `${weekdays[t.dayOfWeek - 1] ?? ''}, ${months[t.month - 1] ?? ''} ${String(t.day)}, ${String(t.year)}`,
    clock: `${String(hour12)}:${String(t.minute).padStart(2, '0')}`,
    period: t.hour < 12 ? 'AM' : 'PM',
  };
};

const timeline = fc
  .tuple(zoneArb, localDateTimeArb, fc.integer({ min: 1, max: 72 * 60 }))
  .map(([zone, startAt, minutes]) => {
    const endAt = Temporal.PlainDateTime.from(startAt)
      .add({ minutes })
      .toString({ smallestUnit: 'second' });
    return {
      zone,
      workshop: parseWorkshop({ zone, start: startAt, end: endAt }),
    };
  })
  .filter((c): c is typeof c & { workshop: NonNullable<typeof c.workshop> } =>
    isWorkshop(c.workshop),
  );

describe('formatWhen in any zone', () => {
  test.prop([timeline], { numRuns: 300 })(
    'names the start date and both clock times as the zone computes them, then the zone',
    ({ zone, workshop }) => {
      const { start, end } = workshop;
      const from = parts(start.epoch * 1000, zone);
      const to = parts(end.epoch * 1000, zone);
      const text = plain(formatWhen(start, end));
      expect(text).toContain(from.date);
      expect(text).toContain(from.clock);
      expect(text).toContain(to.clock);
      expect(text).toContain(to.period);
      expect(text).toMatch(zoneName);
    },
  );

  const sameDay = timeline.filter(
    ({ zone, workshop }) =>
      parts(workshop.start.epoch * 1000, zone).date ===
      parts(workshop.end.epoch * 1000, zone).date,
  );
  const otherDay = timeline.filter(
    ({ zone, workshop }) =>
      parts(workshop.start.epoch * 1000, zone).date !==
      parts(workshop.end.epoch * 1000, zone).date,
  );

  test.prop([sameDay], { numRuns: 200 })(
    'names the date once when the range stays on one day',
    ({ zone, workshop }) => {
      const { start, end } = workshop;
      const { date } = parts(start.epoch * 1000, zone);
      expect(plain(formatWhen(start, end)).split(date)).toHaveLength(2);
    },
  );

  test.prop([otherDay], { numRuns: 200 })(
    'names both dates when the range ends on another day',
    ({ zone, workshop }) => {
      const { start, end } = workshop;
      const text = plain(formatWhen(start, end));
      expect(text).toContain(parts(start.epoch * 1000, zone).date);
      expect(text).toContain(parts(end.epoch * 1000, zone).date);
    },
  );
});

describe('formatInstant in any zone', () => {
  test.prop([timeline])(
    'names the date, the clock time with its period and the zone',
    ({ zone, workshop }) => {
      const at = parts(workshop.start.epoch * 1000, zone);
      const text = plain(formatInstant(workshop.start));
      expect(text).toContain(at.date);
      expect(text).toContain(`${at.clock} ${at.period}`);
      expect(text).toMatch(zoneName);
    },
  );
});

describe('formatting does not depend on the machine zone', () => {
  const machineZones = [
    'UTC',
    'Asia/Tokyo',
    'America/New_York',
    'Pacific/Kiritimati',
  ];

  const underMachineZone = <T>(machineZone: string, run: () => T): T => {
    const saved = process.env.TZ;
    process.env.TZ = machineZone;
    try {
      return run();
    } finally {
      if (saved === undefined) {
        delete process.env.TZ;
      } else {
        process.env.TZ = saved;
      }
    }
  };

  const machineNow = () => new Intl.DateTimeFormat().resolvedOptions().timeZone;

  vitest('the test can change the machine zone', () => {
    const seen = machineZones.map((z) => underMachineZone(z, machineNow));
    expect(seen).toEqual(machineZones);
  });

  test.prop([timeline], { numRuns: 100 })(
    'gives the same text under each machine zone',
    ({ workshop }) => {
      const { start, end } = workshop;
      const outputs = machineZones.map((z) =>
        underMachineZone(z, () => {
          expect(machineNow()).toBe(z);
          return [formatWhen(start, end), formatInstant(start)];
        }),
      );
      for (const output of outputs) {
        expect(output).toEqual(outputs[0]);
      }
    },
  );
});

describe('formatWhen for zones with a 30 or 45 minute offset', () => {
  const when = (zone: string, start: string, end: string) => {
    const workshop = parseWorkshop({ zone, start, end });
    if (workshop === undefined) {
      throw new Error('fixture workshop is invalid');
    }
    return plain(formatWhen(workshop.start, workshop.end));
  };

  vitest.each([
    ['Asia/Kolkata', '2027-03-01T09:30:00', '2027-03-01T11:00:00', 'GMT+5:30'],
    [
      'Asia/Kathmandu',
      '2027-03-01T09:30:00',
      '2027-03-01T11:00:00',
      'GMT+5:45',
    ],
    [
      'Australia/Lord_Howe',
      '2027-06-12T09:30:00',
      '2027-06-12T13:30:00',
      'GMT+10:30',
    ],
    [
      'Australia/Lord_Howe',
      '2027-01-12T09:30:00',
      '2027-01-12T13:30:00',
      'GMT+11',
    ],
  ])('%s shows %s', (zone, start, end, name) => {
    expect(when(zone, start, end).endsWith(name)).toBe(true);
  });
});

describe('formatting examples', () => {
  const heels = workshopSchema.parse(
    JSON.parse(
      readFileSync(
        'src/content/workshops/beginner-heels-workshop.json',
        'utf8',
      ),
    ),
  );

  const when = (zone: string, start: string, end: string) => {
    const workshop = parseWorkshop({ zone, start, end });
    if (workshop === undefined) {
      throw new Error('fixture workshop is invalid');
    }
    return plain(formatWhen(workshop.start, workshop.end));
  };

  vitest(
    'the beginner heels workshop is Saturday 12 to 4 PM in Los Angeles',
    () => {
      expect(plain(formatWhen(heels.start, heels.end))).toBe(
        'Saturday, January 23, 2027, 12:00 – 4:00 PM PST',
      );
    },
  );

  vitest(
    'the early bird deadline is the last minute of 2026 in Los Angeles',
    () => {
      expect(
        plain(formatInstant(heels.earlyBird?.deadline ?? heels.start)),
      ).toBe('Thursday, December 31, 2026 at 11:59 PM PST');
    },
  );

  vitest.each([
    [
      'across midnight',
      'America/Los_Angeles',
      '2027-01-23T22:00:00',
      '2027-01-24T01:00:00',
      'Saturday, January 23, 2027 at 10:00 PM PST – Sunday, January 24, 2027 at 1:00 AM PST',
    ],
    [
      'across New Year in a zone ahead of UTC',
      'Pacific/Auckland',
      '2027-12-31T20:00:00',
      '2028-01-01T02:00:00',
      'Friday, December 31, 2027 at 8:00 PM GMT+13 – Saturday, January 1, 2028 at 2:00 AM GMT+13',
    ],
    [
      'morning to noon',
      'America/Los_Angeles',
      '2027-01-23T09:00:00',
      '2027-01-23T11:30:00',
      'Saturday, January 23, 2027, 9:00 – 11:30 AM PST',
    ],
    [
      'noon is 12 PM and midnight is 12 AM',
      'America/Los_Angeles',
      '2027-01-23T00:00:00',
      '2027-01-23T12:00:00',
      'Saturday, January 23, 2027, 12:00 AM – 12:00 PM PST',
    ],
    [
      'half an hour offset',
      'Asia/Kolkata',
      '2027-03-01T09:30:00',
      '2027-03-01T11:00:00',
      'Monday, March 1, 2027, 9:30 – 11:00 AM GMT+5:30',
    ],
  ])('%s', (_name, zone, start, end, expected) => {
    expect(when(zone, start, end)).toBe(expected);
  });
});
