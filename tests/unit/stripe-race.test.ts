import { describe, expect, it } from 'vitest';
import { apply, observe, sync } from '../../src/stripe/apply';
import { desiredFrom } from '../../src/stripe/desired';
import { FakeStripe } from '../../src/stripe/fake';
import type { Desired } from '../../src/stripe/model';
import { plan } from '../../src/stripe/plan';
import {
  BEFORE,
  SITE,
  activeLinkOf,
  committedPlaces,
  linksOf,
  workshopWith,
} from './stripe-support';

const CAPACITY = 3;
const zone = 'America/Los_Angeles';
const soldOf = (fake: FakeStripe) =>
  [...fake.state.links.values()].reduce((sum, l) => sum + l.count, 0);

function standardOnly(price: number): Desired {
  return desiredFrom(
    workshopWith({ capacity: CAPACITY, price, earlyBird: undefined }),
    SITE,
    BEFORE,
  );
}

async function oneSold() {
  const fake = new FakeStripe();
  await sync(fake, standardOnly(6500));
  const old = activeLinkOf(fake, 'standard');
  fake.sell(old.id, 1);
  return { fake, old, repriced: standardOnly(7000) };
}

describe('a sale while a superseded link is being replaced', () => {
  it('oversells when the plan is applied in one pass (the race)', async () => {
    const { fake, old, repriced } = await oneSold();
    fake.sellAfterWrite(1, old.id, 1);
    await apply(fake, plan(repriced, await observe(fake, repriced)));
    expect(committedPlaces(fake)).toBeGreaterThan(CAPACITY);
  });

  it('sold before the old link is closed: the new link gets only what is left', async () => {
    const { fake, old, repriced } = await oneSold();
    fake.sellAfterWrite(1, old.id, 1);
    await sync(fake, repriced);
    expect(soldOf(fake)).toBe(2);
    expect(committedPlaces(fake)).toBe(CAPACITY);
    const fresh = linksOf(fake, 'standard').find((l) => l.active);
    expect(fresh?.limit).toBe(1);
    expect(fresh?.count).toBe(0);
  });

  it('sold before the first write: nothing oversold either', async () => {
    const { fake, old, repriced } = await oneSold();
    fake.sellAfterWrite(0, old.id, 1);
    await sync(fake, repriced);
    expect(committedPlaces(fake)).toBe(CAPACITY);
    expect(activeLinkOf(fake, 'standard').limit).toBe(1);
  });

  it('the last place sold in the window leaves no new link at all', async () => {
    const { fake, old, repriced } = await oneSold();
    fake.sellAfterWrite(1, old.id, 2);
    await sync(fake, repriced);
    expect(soldOf(fake)).toBe(3);
    expect(committedPlaces(fake)).toBe(CAPACITY);
    expect(linksOf(fake, 'standard').filter((l) => l.active)).toHaveLength(0);
  });

  it('sold on the standard link after the early link was closed: both new shares come from the fresh count', async () => {
    const fake = new FakeStripe();
    await sync(
      fake,
      desiredFrom(workshopWith({ capacity: CAPACITY }), SITE, BEFORE),
    );
    const standard = activeLinkOf(fake, 'standard');
    const priced = desiredFrom(
      workshopWith({
        capacity: CAPACITY,
        price: 7000,
        earlyBird: {
          price: 5500,
          deadline: { at: '2026-12-31T23:59:59', zone },
        },
      }),
      SITE,
      BEFORE,
    );
    fake.sellAfterWrite(3, standard.id, 1);
    await sync(fake, priced);
    expect(soldOf(fake)).toBe(1);
    expect(committedPlaces(fake)).toBe(CAPACITY);
    const open = [...fake.state.links.values()].filter((l) => l.active);
    expect(open.map((l) => [l.metadata.tier ?? 'standard', l.limit])).toEqual([
      ['early', 1],
      ['standard', 1],
    ]);
  });
});
