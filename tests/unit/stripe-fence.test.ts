import { describe, expect, it } from 'vitest';
import { createWorld } from '../../src/payments/fake-checkout/core';
import { observe, StaleBundle, sync, SyncFailed } from '../../src/stripe/apply';
import { desiredFrom } from '../../src/stripe/desired';
import { FakeStripe } from '../../src/stripe/fake';
import { generationOf } from '../../src/stripe/generation';
import type { Action, ObservedLink } from '../../src/stripe/model';
import { clockOnly } from '../../src/stripe/plan';
import { runCutoffSync } from '../../src/stripe/scheduled';
import {
  FIRST_LATE_MOMENT,
  LAST_EARLY_MOMENT,
  SITE,
  activeLinkOf,
  stateOf,
  workshopInput,
  workshopWith,
} from './stripe-support';

const KEY = ['sk', 'test', 'fencetick0001'].join('_');
const workshop = workshopWith({});

const tick = (fake: FakeStripe, now: Date, file = workshop) =>
  runCutoffSync({
    key: KEY,
    environment: 'development',
    now,
    workshops: [file],
    siteUrl: SITE,
    createGateway: () => fake,
  });

const theProduct = (fake: FakeStripe) => {
  const [product] = fake.state.products.values();
  if (product === undefined) throw new Error('no product');
  return product;
};

describe('the Worker holds a generation stamp', () => {
  it.each([
    ['no stamp', (f: FakeStripe) => delete theProduct(f).generation],
    ['another stamp', (f: FakeStripe) => (theProduct(f).generation = 'other')],
  ])(
    'writes nothing and fails visibly when the account has %s',
    async (_name, damage) => {
      const world = await createWorld(workshop, SITE, LAST_EARLY_MOMENT);
      damage(world.stripe);
      const before = stateOf(world.stripe);
      const writes = world.stripe.writeCalls;
      await expect(tick(world.stripe, FIRST_LATE_MOMENT)).rejects.toThrow(
        /cut-off sync failed for: beginner-heels-workshop \(stale bundle/,
      );
      expect(world.stripe.writeCalls).toBe(writes);
      expect(stateOf(world.stripe)).toEqual(before);
    },
  );

  it('names both generations in the error', async () => {
    const world = await createWorld(workshop, SITE, LAST_EARLY_MOMENT);
    theProduct(world.stripe).generation = 'other';
    const mine = await generationOf(workshop, SITE);
    await expect(tick(world.stripe, FIRST_LATE_MOMENT)).rejects.toThrow(
      new RegExp(`account generation other, this Worker ${mine}`),
    );
  });

  it('refuses a previously observed account if its product has disappeared', async () => {
    const { stripe } = await createWorld(workshop, SITE, LAST_EARLY_MOMENT);
    const generation = await generationOf(workshop, SITE);
    const want = desiredFrom(workshop, SITE, FIRST_LATE_MOMENT);
    const seen = await observe(stripe, want);
    stripe.state.products.delete(want.product.id);
    const writes = stripe.writeCalls;
    const run = sync(stripe, want, seen, {
      generation,
      restrict: clockOnly(want),
    });
    await expect(run).rejects.toMatchObject({ name: 'StaleBundle' });
    await expect(run).rejects.toThrow(
      `account generation none, this Worker ${generation}`,
    );
    expect(stripe.writeCalls).toBe(writes);
    expect(activeLinkOf(stripe, 'early').active).toBe(true);
  });

  it('leaves a swap alone if another generation takes over after the close', async () => {
    const { stripe } = await createWorld(workshop, SITE, LAST_EARLY_MOMENT);
    const generation = await generationOf(workshop, SITE);
    const want = desiredFrom(workshop, SITE, LAST_EARLY_MOMENT);
    const old = activeLinkOf(stripe, 'early');
    old.termsRequired = false;
    const update = stripe.updateLink.bind(stripe);
    stripe.updateLink = async (id, changes) => {
      await update(id, changes);
      theProduct(stripe).generation = 'new-owner';
    };
    const writes = stripe.writeCalls;
    await expect(
      sync(stripe, want, undefined, {
        generation,
        restrict: (action) => action,
      }),
    ).rejects.toBeInstanceOf(StaleBundle);
    expect(stripe.writeCalls - writes).toBe(1);
    expect(old.active).toBe(false);
  });

  it('with a matching stamp closes the early link and moves its places', async () => {
    const world = await createWorld(workshop, SITE, LAST_EARLY_MOMENT);
    const result = await tick(world.stripe, FIRST_LATE_MOMENT);
    expect(result.writeCalls).toBeGreaterThan(0);
    expect(
      [...world.stripe.state.links.values()].filter(
        (l) => l.metadata.tier === 'early' && l.active,
      ),
    ).toEqual([]);
    expect(activeLinkOf(world.stripe, 'standard').limit).toBe(50);
  });

  it('skips a drifted field it may not fix and still closes the early link', async () => {
    const world = await createWorld(workshop, SITE, LAST_EARLY_MOMENT);
    const early = activeLinkOf(world.stripe, 'early');
    const standard = activeLinkOf(world.stripe, 'standard');
    standard.redirectUrl = 'https://dashboard.example/edited';
    const result = await tick(world.stripe, FIRST_LATE_MOMENT);
    expect(result.skipped).toBeGreaterThan(0);
    expect(standard.redirectUrl).toBe('https://dashboard.example/edited');
    expect(early.active).toBe(false);
  });

  it('writes only the places move of a mixed update and leaves the Dashboard redirect', async () => {
    const world = await createWorld(workshop, SITE, LAST_EARLY_MOMENT);
    const standard = activeLinkOf(world.stripe, 'standard');
    const early = activeLinkOf(world.stripe, 'early');
    standard.redirectUrl = 'https://dashboard.example/edited';
    const limitBefore = standard.limit;
    const result = await tick(world.stripe, FIRST_LATE_MOMENT);
    expect(early.active).toBe(false);
    expect(standard.limit).toBe(50);
    expect(standard.limit).not.toBe(limitBefore);
    expect(standard.redirectUrl).toBe('https://dashboard.example/edited');
    expect(result.skipped).toBeGreaterThan(0);
  });

  it('a plan of only forbidden drift writes nothing and settles', async () => {
    const world = await createWorld(workshop, SITE, LAST_EARLY_MOMENT);
    activeLinkOf(world.stripe, 'standard').redirectUrl = 'https://x.example/';
    const writes = world.stripe.writeCalls;
    const result = await tick(world.stripe, LAST_EARLY_MOMENT);
    expect(world.stripe.writeCalls).toBe(writes);
    expect(result.writeCalls).toBe(0);
    expect(result.skipped).toBeGreaterThan(0);
  });

  it('does not loop on a refused action and reports it once settled', async () => {
    const world = await createWorld(workshop, SITE, LAST_EARLY_MOMENT);
    activeLinkOf(world.stripe, 'standard').redirectUrl = 'https://x.example/';
    const first = await tick(world.stripe, LAST_EARLY_MOMENT);
    expect(first.skipped).toBeGreaterThan(0);
    const writes = world.stripe.writeCalls;
    await tick(world.stripe, LAST_EARLY_MOMENT);
    expect(world.stripe.writeCalls).toBe(writes);
  });

  it('a laptop sync without a fence is unchanged', async () => {
    const fake = new FakeStripe();
    const want = desiredFrom(workshop, SITE, LAST_EARLY_MOMENT);
    await sync(fake, want);
    expect(await sync(fake, want)).toEqual([]);
    expect(theProduct(fake).generation).toBeUndefined();
  });

  it('throws StaleBundle from sync when a re-observe finds another stamp', async () => {
    const world = await createWorld(workshop, SITE, LAST_EARLY_MOMENT);
    const generation = await generationOf(workshop, SITE);
    const want = {
      ...desiredFrom(workshop, SITE, FIRST_LATE_MOMENT),
      generation,
    };
    world.stripe.sellAfterWrite(
      0,
      activeLinkOf(world.stripe, 'standard').id,
      0,
    );
    const original = world.stripe.updateLink.bind(world.stripe);
    world.stripe.updateLink = async (...args) => {
      await original(...args);
      theProduct(world.stripe).generation = 'laptop-won';
    };
    const writesBefore = world.stripe.writeCalls;
    await expect(
      sync(world.stripe, want, undefined, {
        generation,
        restrict: clockOnly(want),
      }),
    ).rejects.toBeInstanceOf(StaleBundle);
    expect(world.stripe.writeCalls - writesBefore).toBe(1);
  });
});

describe('the stamp is read after the links', () => {
  it('a laptop sync between the Worker product read and link read leaves the new link alone', async () => {
    const world = await createWorld(workshop, SITE, LAST_EARLY_MOMENT);
    const newFile = workshopWith({
      price: 7000,
      earlyBird: { price: 5500, deadline: workshopInput.earlyBird.deadline },
    });
    const fake = world.stripe;
    const laptop = async () => {
      const want = {
        ...desiredFrom(newFile, SITE, FIRST_LATE_MOMENT),
        generation: await generationOf(newFile, SITE),
      };
      await sync(fake, want);
    };
    const readLinks = fake.listLinks.bind(fake);
    let before = -1;
    fake.listLinks = async () => {
      if (before === -1) {
        before = 0;
        await laptop();
        before = fake.writeCalls;
      }
      return readLinks();
    };
    await expect(tick(fake, FIRST_LATE_MOMENT)).rejects.toThrow(/stale bundle/);
    expect(before).toBeGreaterThan(0);
    expect(fake.writeCalls).toBe(before);
    expect(activeLinkOf(fake, 'standard').priceId).toBe(
      [...fake.state.prices.values()].find((p) => p.active && p.amount === 7000)
        ?.id,
    );
  });
});

describe('the Worker after a failed and restored link swap', () => {
  it('makes no write and leaves the restored link live', async () => {
    const world = await createWorld(workshop, SITE, LAST_EARLY_MOMENT);
    const old = activeLinkOf(world.stripe, 'early');
    old.termsRequired = !old.termsRequired;
    world.stripe.failOn('createLink');
    const operator = await sync(
      world.stripe,
      desiredFrom(workshop, SITE, LAST_EARLY_MOMENT),
    ).catch((error: unknown) => error);
    expect(operator).toBeInstanceOf(SyncFailed);
    expect(activeLinkOf(world.stripe, 'early').id).toBe(old.id);
    const before = stateOf(world.stripe);
    const writes = world.stripe.writeCalls;
    await tick(world.stripe, LAST_EARLY_MOMENT);
    expect(world.stripe.writeCalls).toBe(writes);
    expect(stateOf(world.stripe)).toEqual(before);
    expect(activeLinkOf(world.stripe, 'early').id).toBe(old.id);
  });
});

describe('clockOnly', () => {
  const want = desiredFrom(workshop, SITE, LAST_EARLY_MOMENT);
  const restrict = clockOnly(want);
  const link: ObservedLink = {
    id: 'plink_1',
    active: true,
    url: 'https://buy.stripe.com/x',
    created: 1,
    priceId: 'price_1',
    lineItemId: 'li_1',
    quantity: 1,
    adjustableQuantityEnabled: false,
    limit: 1,
    count: 0,
    redirectUrl: null,
    inactiveMessage: null,
    allowPromotionCodes: false,
    automaticTax: false,
    termsRequired: false,
    paymentMethodTypes: null,
    metadata: {},
    nameRequired: true,
    customerCreation: 'always',
    paymentMetadata: {},
    customFields: [],
  };
  const price = {
    id: 'price_1',
    productId: 'p',
    amount: 1,
    currency: 'usd',
    lookupKey: null,
    active: true,
  };

  it.each<[string, Action, Action | 'whole' | undefined]>([
    ['closing any link', { kind: 'deactivateLink', link }, 'whole'],
    [
      'closing a link that a new link replaces',
      { kind: 'deactivateLink', link, swap: true },
      undefined,
    ],
    [
      'moving places',
      { kind: 'updateLink', id: 'l', changes: { limit: 3 } },
      'whole',
    ],
    [
      'switching a link on with its limit',
      { kind: 'updateLink', id: 'l', changes: { limit: 3, active: true } },
      'whole',
    ],
    [
      'marking the early link ended',
      {
        kind: 'updateLink',
        id: 'l',
        changes: { metadata: { early_ended: '1' } },
      },
      'whole',
    ],
    [
      'other metadata',
      { kind: 'updateLink', id: 'l', changes: { metadata: { tier: 'early' } } },
      undefined,
    ],
    [
      'redirect',
      { kind: 'updateLink', id: 'l', changes: { redirectUrl: 'x' } },
      undefined,
    ],
    [
      'a limit with a drifted message (kept: the limit)',
      {
        kind: 'updateLink',
        id: 'l',
        changes: { limit: 3, inactiveMessage: 'x' },
      },
      { kind: 'updateLink', id: 'l', changes: { limit: 3 } },
    ],
    [
      'early metadata beside other metadata',
      {
        kind: 'updateLink',
        id: 'l',
        changes: { metadata: { early_ended: '1', tier: 'x' } },
      },
      {
        kind: 'updateLink',
        id: 'l',
        changes: { metadata: { early_ended: '1' } },
      },
    ],
    [
      'fixing the line item',
      { kind: 'updateLink', id: 'l', changes: { fixLineItem: 'li' } },
      undefined,
    ],
    [
      'retiring the early price',
      {
        kind: 'deactivatePrice',
        price: { ...price, lookupKey: `${want.workshop}-early` },
      },
      'whole',
    ],
    [
      'retiring the standard price',
      {
        kind: 'deactivatePrice',
        price: { ...price, lookupKey: want.workshop },
      },
      undefined,
    ],
    [
      'creating a price',
      {
        kind: 'createPrice',
        productId: 'p',
        amount: 1,
        currency: 'usd',
        lookupKey: 'k',
        transferLookupKey: false,
      },
      undefined,
    ],
    [
      'creating a product',
      { kind: 'createProduct', id: 'p', name: 'n' },
      undefined,
    ],
    [
      'updating a product',
      { kind: 'updateProduct', id: 'p', from: 'a', name: 'b' },
      undefined,
    ],
    [
      'a promo code',
      {
        kind: 'setPromoActive',
        active: false,
        promo: {
          id: 'x',
          active: true,
          couponId: 'k',
          couponManaged: false,
          workshop: null,
          expiresAt: null,
          maxRedemptions: null,
          timesRedeemed: 0,
        },
      },
      undefined,
    ],
  ])('%s: %s', (_name, action, kept) => {
    expect(restrict(action)).toEqual(kept === 'whole' ? action : kept);
  });
});
