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
