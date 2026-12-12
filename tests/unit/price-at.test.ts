import { readFileSync } from 'node:fs';
import { describe, expect, test as vitest } from 'vitest';
import { test, fc } from '@fast-check/vitest';
import { Temporal } from 'temporal-polyfill';
import { workshopSchema, type Workshop } from '../../src/lib/content-schema';
import { priceAt } from '../../src/lib/price';
import {
  addDays,
  currencyArb,
  hasEarlyBird,
  isWorkshop,
  type EarlyWorkshop,
  januaryTransitions,
  localDateTimeArb,
  localTime,
  parseWorkshop,
  zoneArb,
} from './support/workshops';

const SECOND = 1000;
const YEAR = 366 * 24 * 3600 * SECOND;

const early = fc.integer({ min: 100, max: 99_999 });
const gap = fc.integer({ min: 1, max: 5000 });

const earlyCase = fc
  .tuple(
    zoneArb,
    localDateTimeArb,
    fc.integer({ min: 1, max: 90 }),
    early,
    gap,
    currencyArb,
  )
  .map(([zone, deadlineAt, days, earlyPrice, extra, currency]) => ({
    zone,
    deadlineAt,
    earlyPrice,
    extra,
    currency,
    workshop: parseWorkshop({
      zone,
      deadline: deadlineAt,
      start: addDays(deadlineAt, days),
      earlyPrice,
      price: earlyPrice + extra,
      currency,
    }),
  }))
  .filter((c): c is typeof c & { workshop: EarlyWorkshop } =>
    hasEarlyBird(c.workshop),
  );

const standardCase = fc
  .tuple(zoneArb, localDateTimeArb, early, gap, currencyArb)
  .map(([zone, startAt, earlyPrice, extra, currency]) => ({
    price: earlyPrice + extra,
    currency,
    workshop: parseWorkshop({
      zone,
      start: startAt,
      price: earlyPrice + extra,
      currency,
    }),
  }))
  .filter((c): c is typeof c & { workshop: Workshop } =>
    isWorkshop(c.workshop),
  );

describe('priceAt around the deadline in any zone', () => {
  test.prop([earlyCase], { numRuns: 300 })(
    'is early up to the deadline second and standard from the next one',
    ({ zone, deadlineAt, earlyPrice, extra, currency, workshop }) => {
      const { deadline } = workshop.earlyBird;
      const deadlineMs =
        Temporal.PlainDateTime.from(deadlineAt).toZonedDateTime(
          zone,
        ).epochMilliseconds;
      expect(deadline.epoch * SECOND).toBe(deadlineMs);

      for (const ms of [deadlineMs - YEAR, deadlineMs - SECOND, deadlineMs]) {
        expect(priceAt(workshop, new Date(ms))).toEqual({
          tier: 'early',
          amount: earlyPrice,
          currency,
          deadline,
        });
      }
      for (const ms of [
        deadlineMs + 1,
        deadlineMs + SECOND,
        deadlineMs + YEAR,
      ]) {
        expect(priceAt(workshop, new Date(ms))).toEqual({
          tier: 'standard',
          amount: earlyPrice + extra,
          currency,
        });
      }
    },
  );

  test.prop([standardCase, fc.integer({ min: -8.64e15, max: 8.64e15 })])(
    'with no early bird it is standard at any time',
    ({ price, currency, workshop }, ms) => {
      expect(priceAt(workshop, new Date(ms))).toEqual({
        tier: 'standard',
        amount: price,
        currency,
      });
    },
  );
});

describe('priceAt where a zone changes offset in January', () => {
  const transitions = januaryTransitions();

  vitest('some zone changes offset in a January between 2010 and 2030', () => {
    expect(transitions.length).toBeGreaterThan(0);
  });

  vitest(
    'the deadline built on each transition is early at it and standard one second later',
    () => {
      let checked = 0;
      for (const { zone, epochSeconds } of transitions) {
        for (const instant of [epochSeconds - 1, epochSeconds]) {
          const local = localTime(instant * SECOND, zone);
          const workshop = parseWorkshop({
            zone,
            deadline: local,
            start: addDays(local, 30),
          });
          if (workshop?.earlyBird?.deadline.epoch !== instant) {
            continue;
          }
          checked++;
          expect(priceAt(workshop, new Date(instant * SECOND)).tier).toBe(
            'early',
          );
          expect(
            priceAt(workshop, new Date(instant * SECOND + SECOND)).tier,
          ).toBe('standard');
          expect(
            priceAt(workshop, new Date(instant * SECOND - SECOND)).tier,
          ).toBe('early');
        }
      }
      expect(checked).toBeGreaterThan(0);
    },
  );
});

describe('priceAt for the beginner heels workshop', () => {
  const file: unknown = JSON.parse(
    readFileSync('src/content/workshops/beginner-heels-workshop.json', 'utf8'),
  );
  const workshop = workshopSchema.parse(file);

  vitest.each([
    ['2026-12-01T00:00:00Z', 'early', 5000],
    ['2027-01-01T07:59:58Z', 'early', 5000],
    ['2027-01-01T07:59:59Z', 'early', 5000],
    ['2027-01-01T08:00:00Z', 'standard', 6500],
    ['2027-01-23T20:00:00Z', 'standard', 6500],
  ])('at %s the tier is %s at %i cents of USD', (now, tier, amount) => {
    const quote = priceAt(workshop, new Date(now));
    expect(quote.tier).toBe(tier);
    expect(quote.amount).toBe(amount);
    expect(quote.currency).toBe('USD');
  });

  vitest('the early quote carries the deadline from the file', () => {
    const quote = priceAt(workshop, new Date('2026-12-12T00:00:00Z'));
    expect(quote).toHaveProperty('deadline.at', '2026-12-31T23:59:59');
    expect(quote).toHaveProperty('deadline.zone', 'America/Los_Angeles');
  });

  vitest('the standard quote has no deadline', () => {
    expect(
      priceAt(workshop, new Date('2027-01-02T00:00:00Z')),
    ).not.toHaveProperty('deadline');
  });
});
