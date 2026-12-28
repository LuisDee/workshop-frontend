import { driftOf } from '../../src/stripe/drift';
import { plan } from '../../src/stripe/plan';
import { expect, it } from 'vitest';
import { observe, sync } from '../../src/stripe/apply';
import { desiredFrom } from '../../src/stripe/desired';
import { FakeStripe } from '../../src/stripe/fake';
import {
  activeLinkOf,
  AFTER,
  BEFORE,
  linksOf,
  SITE,
  workshopInput,
  workshopWith,
} from './stripe-support';

const capped = (places: unknown, price = workshopInput.earlyBird.price) =>
  workshopWith({
    capacity: 55,
    earlyBird: { ...workshopInput.earlyBird, price, places },
  });

it.each([0, -1, 1.5, '2', 56])('rejects invalid early places %s', (places) => {
  expect(() => capped(places)).toThrow(/places/);
});

function openings(fake: FakeStripe) {
  const open = (tier: 'early' | 'standard') =>
    linksOf(fake, tier).reduce(
      (sum, l) =>
        sum + (l.active ? Math.max(0, (l.limit ?? Infinity) - l.count) : 0),
      0,
    );
  return [open('early'), open('standard')];
}

it.each([
  [undefined, 19, 0, 0, 35, 1],
  [25, 19, 0, 0, 6, 30],
  [25, 19, 4, 0, 6, 26],
  [19, 19, 0, 0, 0, 36],
  [15, 19, 0, 0, 0, 36],
  [25, 24, 30, 0, 1, 0],
  [25, 25, 29, 0, 0, 1],
  [undefined, 54, 0, 0, 1, 0],
  [25, 25, 30, 0, 0, 0],
  [55, 19, 0, 0, 35, 1],
  [25, 19, 0, 1, 6, 31],
  [19, 19, 0, 1, 0, 37],
  [25, 25, 30, 1, 0, 1],
  [undefined, 19, 0, 1, 36, 1],
] as const)(
  'cap %s with %i early, %i standard and %i returned leaves %i early and %i standard',
  async (cap, e, s, placesReturned, early, standard) => {
    const fake = new FakeStripe();
    const initial = desiredFrom(capped(s > 1 ? cap : undefined), SITE, BEFORE);
    await sync(fake, initial);
    fake.sell(activeLinkOf(fake, 'early').id, e);
    fake.sell(activeLinkOf(fake, 'standard').id, s);
    const desired = {
      ...desiredFrom(capped(cap), SITE, BEFORE),
      placesReturned,
    };
    await sync(fake, desired);
    expect(openings(fake)).toEqual([early, standard]);
    expect(await sync(fake, desired)).toEqual([]);
  },
);

it('counts replaced links, stays closed on a return, reopens on a raise and retires at the deadline', async () => {
  const fake = new FakeStripe();
  await sync(fake, desiredFrom(capped(5), SITE, BEFORE));
  fake.sell(activeLinkOf(fake, 'early').id, 2);
  const revised = (cap: number, now = BEFORE) =>
    desiredFrom(capped(cap, 4900), SITE, now);
  await sync(fake, revised(5));
  expect(openings(fake)).toEqual([3, 50]);
  fake.sell(activeLinkOf(fake, 'early').id, 3);
  await sync(fake, { ...revised(5), placesReturned: 1 });
  expect(openings(fake)).toEqual([0, 51]);
  await sync(fake, revised(7));
  expect(openings(fake)).toEqual([2, 48]);
  await sync(fake, revised(7, AFTER));
  expect(openings(fake)).toEqual([0, 50]);
  await sync(fake, revised(7));
  expect(openings(fake)).toEqual([0, 50]);
});

it('a sale during replacement reduces the new early limit before any more can sell', async () => {
  const fake = new FakeStripe();
  await sync(fake, desiredFrom(capped(3), SITE, BEFORE));
  const early = activeLinkOf(fake, 'early');
  fake.sell(early.id, 1);
  fake.sellAfterWrite(1, early.id, 1);
  const revised = desiredFrom(capped(3, 4900), SITE, BEFORE);
  await sync(fake, revised);
  expect(openings(fake)).toEqual([1, 52]);
  const replacement = activeLinkOf(fake, 'early');
  expect(replacement.limit).toBe(1);
  fake.sell(replacement.id, 1);
  const seen = await observe(fake, revised);
  expect(driftOf(plan(revised, seen), seen, revised)).toEqual([]);
  expect(openings(fake)).toEqual([0, 52]);
});

it.each([
  [5, 2],
  [2, 5],
])('moving a cap from %i to %i never raises first', async (from, to) => {
  const fake = new FakeStripe();
  await sync(fake, desiredFrom(capped(from), SITE, BEFORE));
  fake.crashAfter(1);
  const next = desiredFrom(capped(to), SITE, BEFORE);
  await expect(sync(fake, next)).rejects.toThrow();
  expect(openings(fake)).toEqual([2, 50]);
  fake.crashAfter(Infinity);
  await sync(fake, next);
  expect(openings(fake)).toEqual([to, 55 - to]);
});

it('preserves the cap and pool through seeded sales, returns, edits and interrupted syncs', async () => {
  for (let seed = 1; seed <= 4000; seed++) {
    let state = seed;
    const pick = (size: number) => {
      state = (state * 1664525 + 1013904223) >>> 0;
      return Math.floor((state / 2 ** 32) * size);
    };
    const fake = new FakeStripe();
    const capacity = 3 + pick(6);
    let places = 1 + pick(capacity);
    let price = workshopInput.price;
    let earlyPrice = workshopInput.earlyBird.price;
    let waiverRequired = true;
    let placesReturned = 0;
    let now = BEFORE;
    const sold = (tier: 'early' | 'standard') =>
      linksOf(fake, tier).reduce((n, link) => n + link.count, 0);
    const paid = () => sold('early') + sold('standard') - placesReturned;
    const expectShares = () => {
      const left = capacity - paid();
      const early =
        now === AFTER
          ? 0
          : Math.min(
              Math.max(0, places - sold('early')),
              left >= 2 ? left - 1 : left,
            );
      expect(openings(fake), `seed ${String(seed)}`).toEqual([
        early,
        left - early,
      ]);
    };
    for (let step = 0; step < 12; step++) {
      const op = pick(9);
      const before = sold('early');
      const previousCap = places;
      if (op < 3) {
        const link = linksOf(fake, op < 2 ? 'early' : 'standard').find(
          (l) => l.active,
        );
        if (link) fake.sell(link.id, 1);
      } else {
        if (op === 3) places = 1 + pick(capacity);
        if (op === 4)
          earlyPrice =
            earlyPrice === 4900 ? workshopInput.earlyBird.price : 4900;
        if (op === 5) waiverRequired = !waiverRequired;
        if (op === 6 && paid() > 0) placesReturned++;
        if (op === 7 && step > 8) now = AFTER;
        if (op === 8) price = price === 7000 ? workshopInput.price : 7000;
        const workshop = workshopWith({
          capacity,
          price,
          waiverRequired,
          earlyBird: { ...workshopInput.earlyBird, price: earlyPrice, places },
        });
        const desired = { ...desiredFrom(workshop, SITE, now), placesReturned };
        const seen = await observe(fake, desired);
        const open = seen.links.filter((l) => l.active);
        const racing = open[pick(open.length)];
        if (racing && pick(2) && plan(desired, seen).length > 0) {
          fake.sellAfterWrite(0, racing.id, 1);
        }
        if (pick(4) === 0) fake.crashAfter(pick(5));
        try {
          await sync(fake, desired, seen);
        } catch (error) {
          if (!(
            error instanceof Error && error.message.includes('fake: crashed')
          ))
            throw error;
          fake.crashAfter(Infinity);
          await sync(fake, desired);
        }
        fake.crashAfter(Infinity);
        expectShares();
      }
      expect(sold('early'), `seed ${String(seed)}`).toBeLessThanOrEqual(
        Math.max(before, previousCap, places),
      );
      expect(paid(), `seed ${String(seed)}`).toBeLessThanOrEqual(capacity);
    }
  }
});
