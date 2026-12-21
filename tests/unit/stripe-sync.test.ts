import { describe, expect, it } from 'vitest';
import { checkoutCollection, desiredFrom } from '../../src/stripe/desired';
import { FakeStripe } from '../../src/stripe/fake';
import type { Desired } from '../../src/stripe/model';
import {
  activeLinkOf,
  activeLinks,
  activePrices,
  activePromos,
  AFTER,
  BEFORE,
  committedPlaces,
  desired,
  desiredAfter,
  linksOf,
  planFor,
  priceByKey,
  repriced,
  SITE,
  stateOf,
  sync,
  testBookingModes,
  testBookingWorkshop,
  withoutEarlyBird,
  workshopInput,
  writesDuring,
} from './stripe-support';

const CAPACITY = 50;
const KEY = 'beginner-heels-2027-01-23';

async function synced(want: Desired = desired) {
  const fake = new FakeStripe();
  await sync(fake, want);
  return fake;
}

const variants = (enabled: boolean) => ({
  desired: desiredFrom(testBookingWorkshop(enabled), SITE, BEFORE),
  desiredAfter: desiredFrom(testBookingWorkshop(enabled), SITE, AFTER),
  repriced: desiredFrom(
    testBookingWorkshop(enabled, {
      price: 7000,
      earlyBird: { price: 5500, deadline: workshopInput.earlyBird.deadline },
    }),
    SITE,
    BEFORE,
  ),
});

const only = <T>(items: readonly T[]): T => {
  expect(items).toHaveLength(1);
  return items[0] as T;
};

describe('a fresh account', () => {
  it('gets the product, both prices, both links and no coupon or promotion code', async () => {
    const fake = await synced();
    expect(fake.state.products.get('workshop-beginner-heels-workshop')).toEqual(
      {
        id: 'workshop-beginner-heels-workshop',
        name: 'Beginner Heels Workshop',
        active: true,
      },
    );
    const prices = activePrices(fake);
    expect(prices.map((p) => [p.amount, p.currency, p.lookupKey])).toEqual([
      [5000, 'usd', `${KEY}-early`],
      [6500, 'usd', KEY],
    ]);
    const early = activeLinkOf(fake, 'early');
    const standard = activeLinkOf(fake, 'standard');
    expect(early).toMatchObject({
      priceId: prices[0]?.id,
      quantity: 1,
      adjustableQuantityEnabled: false,
      limit: 49,
      redirectUrl:
        'https://workshop.example/thanks/?session_id={CHECKOUT_SESSION_ID}',
      inactiveMessage:
        'This early-bird link is closed. See the workshop page for the current price and places.',
      allowPromotionCodes: false,
      automaticTax: false,
      termsRequired: true,
      paymentMethodTypes: ['card', 'cashapp'],
      metadata: { workshop: KEY, tier: 'early' },
    });
    expect(standard).toMatchObject({
      priceId: prices[1]?.id,
      limit: 1,
      inactiveMessage: 'Sorry, Beginner Heels Workshop is sold out.',
      allowPromotionCodes: false,
      metadata: { workshop: KEY, tier: 'standard' },
    });
    expect(activePromos(fake)).toEqual([]);
    expect(fake.calls).not.toContain('createCoupon');
    expect(fake.calls).not.toContain('createPromoCode');
  });

  it('plans nothing and writes nothing the second time', async () => {
    const fake = await synced();
    const before = stateOf(fake);
    expect(await planFor(fake, desired)).toEqual([]);
    expect(await writesDuring(fake, () => sync(fake))).toBe(0);
    expect(stateOf(fake)).toEqual(before);
  });

  it('holds only the standard price and link when the file has no early bird', async () => {
    const fake = await synced(withoutEarlyBird);
    expect(activePrices(fake).map((p) => p.lookupKey)).toEqual([KEY]);
    expect(only(activeLinks(fake))).toMatchObject({ limit: CAPACITY });
  });
});

async function addSecondLink(f: FakeStripe, tier: 'early' | 'standard') {
  const first = activeLinkOf(f, tier);
  await f.createLink({
    priceId: first.priceId,
    limit: 5,
    redirectUrl: first.redirectUrl ?? '',
    inactiveMessage: '',
    allowPromotionCodes: false,
    automaticTax: false,
    termsRequired: true,
    ...checkoutCollection(KEY),
    paymentMethodTypes: ['card', 'cashapp'],
    metadata: first.metadata,
  });
}

describe('a single field drifted by hand', () => {
  const drifts: [string, (fake: FakeStripe) => void | Promise<void>][] = [
    [
      'product name',
      (f) => {
        for (const p of f.state.products.values()) p.name = 'Old';
      },
    ],
    ['standard limit', (f) => void (activeLinkOf(f, 'standard').limit = 9)],
    ['early limit', (f) => void (activeLinkOf(f, 'early').limit = 20)],
    [
      'early redirect url',
      (f) => void (activeLinkOf(f, 'early').redirectUrl = null),
    ],
    [
      'early inactive message',
      (f) => void (activeLinkOf(f, 'early').inactiveMessage = 'x'),
    ],
    [
      'promotion box switched on, early',
      (f) => void (activeLinkOf(f, 'early').allowPromotionCodes = true),
    ],
    [
      'promotion box switched on, standard',
      (f) => void (activeLinkOf(f, 'standard').allowPromotionCodes = true),
    ],
    [
      'automatic tax switched on',
      (f) => void (activeLinkOf(f, 'standard').automaticTax = true),
    ],
    [
      'waiver switched off, early',
      (f) => void (activeLinkOf(f, 'early').termsRequired = false),
    ],
    ['quantity', (f) => void (activeLinkOf(f, 'early').quantity = 2)],
    [
      'adjustable quantity',
      (f) =>
        void (activeLinkOf(f, 'standard').adjustableQuantityEnabled = true),
    ],
    [
      'an active promotion code of the workshop',
      (f) => {
        f.state.promos.set('promo_x', {
          id: 'promo_x',
          active: true,
          couponId: 'c1',
          couponManaged: false,
          workshop: KEY,
          expiresAt: 1_800_000_000,
          maxRedemptions: null,
          timesRedeemed: 0,
        });
      },
    ],
    [
      'early price deactivated',
      (f) => void (priceByKey(f, `${KEY}-early`).active = false),
    ],
    [
      'an extra active price',
      async (f) => {
        await f.createPrice({
          productId: 'workshop-beginner-heels-workshop',
          amount: 9900,
          currency: 'usd',
          lookupKey: 'stray',
          transferLookupKey: false,
        });
      },
    ],
    ['an extra active early link', (f) => addSecondLink(f, 'early')],
    ['an extra active standard link', (f) => addSecondLink(f, 'standard')],
  ];

  it.each(drifts)('%s is put back, once', async (_name, drift) => {
    const fake = await synced();
    const reference = stateOf(await synced());
    await drift(fake);
    expect(await planFor(fake, desired)).not.toEqual([]);
    await sync(fake);
    expect(await planFor(fake, desired)).toEqual([]);
    expect(await writesDuring(fake, () => sync(fake))).toBe(0);
    expect(activePrices(fake)).toHaveLength(2);
    expect(activeLinks(fake)).toHaveLength(2);
    expect(activePromos(fake)).toHaveLength(0);
    expect(activeLinkOf(fake, 'standard')).toMatchObject({
      limit: 1,
      quantity: 1,
      adjustableQuantityEnabled: false,
    });
    expect(activeLinkOf(fake, 'early')).toMatchObject({
      limit: 49,
      allowPromotionCodes: false,
    });
    expect(stateOf(fake).products).toEqual(reference.products);
  });

  it('keeps the original link of a tier when two are active', async () => {
    const fake = await synced();
    const original = activeLinkOf(fake, 'early').id;
    await addSecondLink(fake, 'early');
    await sync(fake);
    expect(activeLinkOf(fake, 'early').id).toBe(original);
  });
});

describe('an account made by the single-link sync', () => {
  it('moves to two links without a second standard link, a coupon or a promotion code', async () => {
    const fake = new FakeStripe();
    await fake.createProduct({
      id: 'workshop-beginner-heels-workshop',
      name: 'Beginner Heels Workshop',
    });
    const price = await fake.createPrice({
      productId: 'workshop-beginner-heels-workshop',
      amount: 6500,
      currency: 'usd',
      lookupKey: KEY,
      transferLookupKey: false,
    });
    const old = await fake.createLink({
      priceId: price.id,
      limit: 47,
      redirectUrl:
        'https://workshop.example/thanks/?session_id={CHECKOUT_SESSION_ID}',
      inactiveMessage: 'Sorry, Beginner Heels Workshop is sold out.',
      allowPromotionCodes: true,
      automaticTax: false,
      termsRequired: true,
      ...checkoutCollection(KEY),
      paymentMethodTypes: ['card', 'cashapp'],
      metadata: { workshop: KEY, carried_sales: '3' },
    });
    fake.state.promos.set('promo_old', {
      id: 'promo_old',
      active: true,
      couponId: 'c1',
      couponManaged: false,
      workshop: KEY,
      expiresAt: 1_800_000_000,
      maxRedemptions: null,
      timesRedeemed: 0,
    });
    fake.sell(old.id, 5);
    await sync(fake);
    expect(activePromos(fake)).toEqual([]);
    expect(fake.state.links.get(old.id)).toMatchObject({
      active: true,
      allowPromotionCodes: false,
      count: 5,
    });
    expect(linksOf(fake, 'standard')).toHaveLength(1);
    expect(committedPlaces(fake)).toBe(CAPACITY);
    expect(await planFor(fake, desired)).toEqual([]);
  });
});

describe('the cut-off', () => {
  it('turns off the early link and price, gives every place to the standard link, then plans nothing', async () => {
    const fake = await synced();
    fake.sell(activeLinkOf(fake, 'early').id, 10);
    const early = activeLinkOf(fake, 'early');
    await sync(fake, desiredAfter);
    expect(fake.state.links.get(early.id)?.active).toBe(false);
    expect(activePrices(fake).map((p) => p.lookupKey)).toEqual([KEY]);
    expect(only(activeLinks(fake))).toMatchObject({
      metadata: { tier: 'standard' },
      limit: 40,
    });
    expect(committedPlaces(fake)).toBe(CAPACITY);
    expect(await planFor(fake, desiredAfter)).toEqual([]);
    expect(await writesDuring(fake, () => sync(fake, desiredAfter))).toBe(0);
  });

  it('keeps the early link off, and never turns it back on, on every later run', async () => {
    const fake = await synced();
    const early = activeLinkOf(fake, 'early');
    await sync(fake, desiredAfter);
    for (let i = 0; i < 3; i += 1) await sync(fake, desiredAfter);
    expect(fake.state.links.get(early.id)?.active).toBe(false);
  });

  it('turns an early link that someone switched on by hand off again', async () => {
    const fake = await synced();
    const early = activeLinkOf(fake, 'early');
    await sync(fake, desiredAfter);
    (fake.state.links.get(early.id) as { active: boolean }).active = true;
    await sync(fake, desiredAfter);
    expect(fake.state.links.get(early.id)?.active).toBe(false);
  });

  it('keeps counting early sales against the pool after the cut-off', async () => {
    const fake = await synced();
    fake.sell(activeLinkOf(fake, 'early').id, 10);
    await sync(fake, desiredAfter);
    fake.sell(activeLinkOf(fake, 'standard').id, 20);
    await sync(fake, desiredAfter);
    expect(activeLinkOf(fake, 'standard')).toMatchObject({
      count: 20,
      limit: 40,
    });
    expect(committedPlaces(fake)).toBe(CAPACITY);
  });
});

describe('one pool of places across both links', () => {
  it('hands the last place to the early link and closes the standard link', async () => {
    const fake = await synced();
    fake.sell(activeLinkOf(fake, 'early').id, 49);
    await sync(fake);
    expect(activeLinks(fake)).toHaveLength(1);
    expect(activeLinkOf(fake, 'early')).toMatchObject({ count: 49, limit: 50 });
    expect(await writesDuring(fake, () => sync(fake))).toBe(0);
    fake.sell(activeLinkOf(fake, 'early').id, 1);
    expect(activeLinks(fake)).toHaveLength(0);
    expect(await writesDuring(fake, () => sync(fake))).toBe(0);
    expect(committedPlaces(fake)).toBe(CAPACITY);
  });

  it('keeps one place on the standard link and raises it after a standard sale', async () => {
    const fake = await synced();
    fake.sell(activeLinkOf(fake, 'early').id, 10);
    fake.sell(activeLinkOf(fake, 'standard').id, 1);
    await sync(fake);
    expect(activeLinkOf(fake, 'standard')).toMatchObject({
      count: 1,
      limit: 2,
    });
    expect(activeLinkOf(fake, 'early')).toMatchObject({ count: 10, limit: 48 });
    expect(committedPlaces(fake)).toBe(CAPACITY);
  });

  it('sells exactly the capacity and no more, whichever links the buyers use', async () => {
    const fake = await synced();
    let sold = 0;
    for (
      let round = 0;
      round < 100 && activeLinks(fake).length > 0;
      round += 1
    ) {
      const link = activeLinks(fake)[round % activeLinks(fake).length];
      if (link === undefined) break;
      fake.sell(link.id, 1);
      sold += 1;
      expect(committedPlaces(fake)).toBeLessThanOrEqual(CAPACITY);
      await sync(fake);
      expect(committedPlaces(fake)).toBeLessThanOrEqual(CAPACITY);
    }
    expect(sold).toBe(CAPACITY);
    expect(activeLinks(fake)).toHaveLength(0);
  });

  it('gets no new link at a new price when nothing is left to sell', async () => {
    const fake = await synced();
    fake.sell(activeLinkOf(fake, 'early').id, 49);
    fake.sell(activeLinkOf(fake, 'standard').id, 1);
    await sync(fake, repriced);
    expect(activeLinks(fake)).toHaveLength(0);
    expect(await planFor(fake, repriced)).toEqual([]);
  });

  it('is not a function of which links exist: replacing a link keeps every sale counted once', async () => {
    const fake = await synced();
    fake.sell(activeLinkOf(fake, 'early').id, 3);
    activeLinkOf(fake, 'early').termsRequired = false;
    await sync(fake);
    expect(activeLinkOf(fake, 'early')).toMatchObject({
      termsRequired: true,
      count: 0,
      limit: 46,
    });
    expect(committedPlaces(fake)).toBe(CAPACITY);
    expect(await planFor(fake, desired)).toEqual([]);
    expect(await writesDuring(fake, () => sync(fake))).toBe(0);
  });
});

describe.each(testBookingModes)(
  'an earlier run that stopped half way, $name',
  ({ enabled }) => {
    const v = variants(enabled);
    type Start = () => Promise<FakeStripe>;
    const scenarios: [string, Start, Desired][] = [
      ['fresh account', () => Promise.resolve(new FakeStripe()), v.desired],
      [
        'early sales, then the standard link sells its place',
        async () => {
          const fake = await synced(v.desired);
          fake.sell(activeLinkOf(fake, 'early').id, 10);
          fake.sell(activeLinkOf(fake, 'standard').id, 1);
          return fake;
        },
        v.desired,
      ],
      [
        'the cut-off, after early sales',
        async () => {
          const fake = await synced(v.desired);
          fake.sell(activeLinkOf(fake, 'early').id, 10);
          return fake;
        },
        v.desiredAfter,
      ],
      [
        'the cut-off, with the last early place gone',
        async () => {
          const fake = await synced(v.desired);
          fake.sell(activeLinkOf(fake, 'early').id, 49);
          return fake;
        },
        v.desiredAfter,
      ],
      [
        'price change after sales',
        async () => {
          const fake = await synced(v.desired);
          fake.sell(activeLinkOf(fake, 'early').id, 3);
          fake.sell(activeLinkOf(fake, 'standard').id, 1);
          return fake;
        },
        v.repriced,
      ],
      [
        'waiver switched off by hand after sales',
        async () => {
          const fake = await synced(v.desired);
          const link = activeLinkOf(fake, 'early');
          fake.sell(link.id, 3);
          link.termsRequired = false;
          return fake;
        },
        v.desired,
      ],
    ];

    it.each(scenarios)(
      '%s converges after a stop at every write, and never commits more than the capacity',
      async (_n, start, want) => {
        const reference = await start();
        const total = await writesDuring(reference, () =>
          sync(reference, want),
        );
        for (let stopAfter = 0; stopAfter < total; stopAfter += 1) {
          const fake = await start();
          fake.crashAfter(stopAfter);
          await expect(sync(fake, want)).rejects.toThrow('crashed');
          expect(committedPlaces(fake)).toBeLessThanOrEqual(CAPACITY);
          fake.crashAfter(Infinity);
          await sync(fake, want);
          expect(committedPlaces(fake)).toBeLessThanOrEqual(CAPACITY);
          expect(stateOf(fake)).toEqual(stateOf(reference));
          expect(await planFor(fake, want)).toEqual([]);
        }
        expect(total).toBeGreaterThan(0);
      },
    );

    it('stays within the capacity after every write of every plan from many starting counts', async () => {
      for (const earlySold of [0, 1, 10, 48, 49]) {
        for (const standardSold of [0, 1]) {
          for (const want of [v.desired, v.desiredAfter]) {
            const start = async () => {
              const fake = await synced(v.desired);
              if (earlySold > 0)
                fake.sell(activeLinkOf(fake, 'early').id, earlySold);
              if (standardSold > 0) {
                fake.sell(activeLinkOf(fake, 'standard').id, standardSold);
              }
              return fake;
            };
            const reference = await start();
            const total = await writesDuring(reference, () =>
              sync(reference, want),
            );
            for (let stopAfter = 0; stopAfter <= total; stopAfter += 1) {
              const fake = await start();
              fake.crashAfter(stopAfter);
              await sync(fake, want).catch(() => undefined);
              expect(committedPlaces(fake)).toBeLessThanOrEqual(CAPACITY);
            }
          }
        }
      }
    });
  },
);

describe('a test booking step that stopped half way', () => {
  const on = desiredFrom(testBookingWorkshop(true), SITE, BEFORE);
  const off = desiredFrom(testBookingWorkshop(false), SITE, BEFORE);
  const raised = desiredFrom(
    testBookingWorkshop(true, { testBooking: { enabled: true, limit: 20 } }),
    SITE,
    BEFORE,
  );
  const scenarios: [string, () => Promise<FakeStripe>, Desired][] = [
    [
      'a coupon with the wrong terms is rebuilt',
      async () => {
        const fake = await synced(on);
        for (const coupon of fake.state.coupons.values()) {
          coupon.appliesToProducts = [];
        }
        return fake;
      },
      on,
    ],
    ['the switch goes off', () => synced(on), off],
    ['the switch goes on', () => synced(off), on],
    ['the limit changes', () => synced(on), raised],
  ];

  it.each(scenarios)(
    '%s: converges after a stop at every write',
    async (_n, start, want) => {
      const reference = await start();
      const total = await writesDuring(reference, () => sync(reference, want));
      expect(total).toBeGreaterThan(0);
      for (let stopAfter = 0; stopAfter < total; stopAfter += 1) {
        const fake = await start();
        fake.crashAfter(stopAfter);
        await expect(sync(fake, want)).rejects.toThrow('crashed');
        expect(committedPlaces(fake)).toBeLessThanOrEqual(CAPACITY);
        expect(activePromos(fake).length).toBeLessThanOrEqual(1);
        fake.crashAfter(Infinity);
        await sync(fake, want);
        expect(stateOf(fake)).toEqual(stateOf(reference));
        expect(await planFor(fake, want)).toEqual([]);
      }
    },
  );
});

describe('a link whose payment methods differ from the file', () => {
  it.each([
    ['null', null],
    ['with WeChat Pay', ['card', 'cashapp', 'wechat_pay']],
  ])(
    'is updated in place when it reads %s, and the second plan is empty',
    async (_name, observed) => {
      const fake = await synced();
      const link = activeLinkOf(fake, 'standard');
      link.paymentMethodTypes = observed;
      const first = await sync(fake);
      expect(first.map((a) => a.kind)).toEqual(['updateLink']);
      expect(activeLinkOf(fake, 'standard')).toMatchObject({
        id: link.id,
        paymentMethodTypes: ['card', 'cashapp'],
      });
      expect(await planFor(fake, desired)).toEqual([]);
      expect(await writesDuring(fake, () => sync(fake))).toBe(0);
    },
  );
});

describe('a link whose waiver setting differs from the file', () => {
  it('is replaced by one with the waiver, counting its sales against the pool, and then plans nothing', async () => {
    const fake = await synced();
    const old = activeLinkOf(fake, 'early');
    fake.sell(old.id, 3);
    old.termsRequired = false;
    await sync(fake);
    expect(fake.state.links.get(old.id)?.active).toBe(false);
    expect(activeLinkOf(fake, 'early')).toMatchObject({
      termsRequired: true,
      paymentMethodTypes: ['card', 'cashapp'],
      count: 0,
      limit: 46,
    });
    expect(committedPlaces(fake)).toBeLessThanOrEqual(CAPACITY);
    expect(await planFor(fake, desired)).toEqual([]);
    expect(await writesDuring(fake, () => sync(fake))).toBe(0);
  });
});

describe('a price change in the file', () => {
  it('makes new prices that hold the keys and keeps one active price and link per tier', async () => {
    const fake = await synced();
    const oldPrices = activePrices(fake);
    const oldLinks = activeLinks(fake);
    fake.sell(activeLinkOf(fake, 'early').id, 3);
    await sync(fake, repriced);
    const prices = activePrices(fake);
    expect(prices.map((p) => [p.amount, p.lookupKey]).sort()).toEqual(
      [
        [5500, `${KEY}-early`],
        [7000, KEY],
      ].sort(),
    );
    for (const old of oldPrices) {
      expect(fake.state.prices.get(old.id)).toMatchObject({
        active: false,
        lookupKey: null,
      });
    }
    for (const old of oldLinks) {
      expect(fake.state.links.get(old.id)?.active).toBe(false);
    }
    expect(activeLinkOf(fake, 'early')).toMatchObject({ limit: 46 });
    expect(activeLinkOf(fake, 'standard')).toMatchObject({ limit: 1 });
    expect(committedPlaces(fake)).toBe(CAPACITY);
    expect(await planFor(fake, repriced)).toEqual([]);
    expect(await writesDuring(fake, () => sync(fake, repriced))).toBe(0);
  });

  it('puts the price back with the earlier sales still counted', async () => {
    const fake = await synced();
    fake.sell(activeLinkOf(fake, 'early').id, 3);
    await sync(fake, repriced);
    fake.sell(activeLinkOf(fake, 'early').id, 2);
    await sync(fake, desired);
    expect(
      activePrices(fake)
        .map((p) => p.amount)
        .sort(),
    ).toEqual([5000, 6500]);
    expect(activeLinkOf(fake, 'early')).toMatchObject({ limit: 44 });
    expect(await planFor(fake, desired)).toEqual([]);
  });
});

describe('a price change that stops after the old links are closed', () => {
  it('leaves no active link, then converges with the sold places counted once', async () => {
    const fake = await synced();
    fake.sell(activeLinkOf(fake, 'early').id, 3);
    const actions = await planFor(fake, repriced);
    const closing = actions.filter((a) => a.kind === 'deactivateLink').length;
    fake.crashAfter(
      actions.findIndex((a) => a.kind === 'deactivateLink') + closing,
    );
    await expect(sync(fake, repriced)).rejects.toThrow('crashed');
    fake.crashAfter(Infinity);
    expect(activeLinks(fake)).toHaveLength(0);
    await sync(fake, repriced);
    expect(activeLinkOf(fake, 'early')).toMatchObject({ limit: 46 });
    expect(await writesDuring(fake, () => sync(fake, repriced))).toBe(0);
  });
});

describe('a sold-out link', () => {
  it('is neither reactivated nor duplicated', async () => {
    const fake = await synced();
    const early = activeLinkOf(fake, 'early');
    fake.sell(early.id, 49);
    fake.sell(activeLinkOf(fake, 'standard').id, 1);
    expect(await writesDuring(fake, () => sync(fake))).toBe(0);
    expect(fake.state.links.size).toBe(2);
    expect(fake.state.links.get(early.id)?.active).toBe(false);
  });
});
