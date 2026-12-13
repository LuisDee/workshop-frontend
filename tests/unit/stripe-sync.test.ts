import { describe, expect, it } from 'vitest';
import { FakeStripe } from '../../src/stripe/fake';
import {
  activeLinks,
  activePrices,
  activePromos,
  desired,
  planFor,
  repriced,
  stateOf,
  sync,
  withoutEarlyBird,
  writesDuring,
} from './stripe-support';

async function synced(want = desired) {
  const fake = new FakeStripe();
  await sync(fake, want);
  return fake;
}

const only = <T>(items: readonly T[]): T => {
  expect(items).toHaveLength(1);
  return items[0] as T;
};

describe('a fresh account', () => {
  it('gets the product, price, coupon, promotion code and link the file describes', async () => {
    const fake = await synced();
    const price = only(activePrices(fake));
    const link = only(activeLinks(fake));
    const promo = only(activePromos(fake));
    expect(fake.state.products.get('workshop-beginner-heels-workshop')).toEqual(
      {
        id: 'workshop-beginner-heels-workshop',
        name: 'Beginner Heels Workshop',
        active: true,
      },
    );
    expect(price).toMatchObject({
      amount: 6500,
      currency: 'usd',
      lookupKey: 'beginner-heels-2027-01-23',
    });
    expect(link).toMatchObject({
      priceId: price.id,
      quantity: 1,
      adjustableQuantityEnabled: false,
      limit: 50,
      redirectUrl:
        'https://workshop.example/thanks/?session_id={CHECKOUT_SESSION_ID}',
      inactiveMessage: 'Sorry, Beginner Heels Workshop is sold out.',
      allowPromotionCodes: true,
      automaticTax: false,
      termsRequired: true,
      paymentMethodTypes: ['card', 'cashapp'],
      metadata: { workshop: 'beginner-heels-2027-01-23' },
    });
    expect(fake.state.coupons.get(promo.couponId)).toMatchObject({
      amountOff: 1500,
      currency: 'usd',
      redeemBy: promo.expiresAt,
    });
    expect(promo.code).toBe('EARLY20270123');
  });

  it('plans nothing and writes nothing the second time', async () => {
    const fake = await synced();
    const before = stateOf(fake);
    expect(await planFor(fake, desired)).toEqual([]);
    expect(await writesDuring(fake, () => sync(fake))).toBe(0);
    expect(stateOf(fake)).toEqual(before);
  });
});

async function addSecondLink(f: FakeStripe) {
  const first = only(activeLinks(f));
  await f.createLink({
    priceId: first.priceId,
    limit: 50,
    redirectUrl: first.redirectUrl ?? '',
    inactiveMessage: '',
    allowPromotionCodes: true,
    automaticTax: false,
    termsRequired: true,
    paymentMethodTypes: ['card', 'cashapp'],
    metadata: first.metadata,
  });
}

describe('a single field drifted by hand', () => {
  const drifts: [string, (fake: FakeStripe) => void | Promise<void>][] = [
    [
      'product name',
      (f) => {
        only([...f.state.products.values()]).name = 'Old';
      },
    ],
    ['payment limit', (f) => void (only(activeLinks(f)).limit = 49)],
    ['redirect url', (f) => void (only(activeLinks(f)).redirectUrl = null)],
    [
      'inactive message',
      (f) => void (only(activeLinks(f)).inactiveMessage = 'x'),
    ],
    [
      'promotion codes switched off',
      (f) => void (only(activeLinks(f)).allowPromotionCodes = false),
    ],
    [
      'automatic tax switched on',
      (f) => void (only(activeLinks(f)).automaticTax = true),
    ],
    [
      'waiver switched off',
      (f) => void (only(activeLinks(f)).termsRequired = false),
    ],
    ['quantity', (f) => void (only(activeLinks(f)).quantity = 2)],
    [
      'adjustable quantity',
      (f) => void (only(activeLinks(f)).adjustableQuantityEnabled = true),
    ],
    [
      'coupon and promotion code gone',
      (f) => {
        f.state.coupons.clear();
        f.state.promos.clear();
      },
    ],
    [
      'promotion code inactive',
      (f) => void (only(activePromos(f)).active = false),
    ],
    [
      'promotion code expiry',
      (f) => void (only(activePromos(f)).expiresAt = 1_800_000_000 - 1),
    ],
    ['price deactivated', (f) => void (only(activePrices(f)).active = false)],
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
    ['an extra active link on the same price', addSecondLink],
  ];

  it.each(drifts)('%s is put back, once', async (_name, drift) => {
    const fake = await synced();
    const reference = stateOf(await synced());
    await drift(fake);
    expect(await planFor(fake, desired)).not.toEqual([]);
    await sync(fake);
    expect(await planFor(fake, desired)).toEqual([]);
    expect(await writesDuring(fake, () => sync(fake))).toBe(0);
    expect(activePrices(fake)).toHaveLength(1);
    expect(activeLinks(fake)).toHaveLength(1);
    expect(activePromos(fake)).toHaveLength(1);
    expect(only(activeLinks(fake))).toMatchObject({
      limit: 50,
      quantity: 1,
      adjustableQuantityEnabled: false,
    });
    expect(stateOf(fake).products).toEqual(reference.products);
  });

  it('keeps the original link when two are active', async () => {
    const fake = await synced();
    const original = only(activeLinks(fake)).id;
    await addSecondLink(fake);
    await sync(fake);
    expect(only(activeLinks(fake)).id).toBe(original);
  });
});

describe('an earlier run that stopped half way', () => {
  const scenarios: [string, () => Promise<FakeStripe>, typeof desired][] = [
    ['fresh account', () => Promise.resolve(new FakeStripe()), desired],
    [
      'price change after sales',
      async () => {
        const fake = await synced();
        fake.sell(only(activeLinks(fake)).id, 3);
        return fake;
      },
      repriced,
    ],
    [
      'waiver switched off by hand after sales',
      async () => {
        const fake = await synced();
        const link = only(activeLinks(fake));
        fake.sell(link.id, 3);
        link.termsRequired = false;
        return fake;
      },
      desired,
    ],
  ];

  it.each(scenarios)(
    '%s converges after a stop at every write',
    async (_n, start, want) => {
      const reference = await start();
      const total = await writesDuring(reference, () => sync(reference, want));
      for (let stopAfter = 0; stopAfter < total; stopAfter += 1) {
        const fake = await start();
        fake.crashAfter(stopAfter);
        await expect(sync(fake, want)).rejects.toThrow('crashed');
        fake.crashAfter(Infinity);
        await sync(fake, want);
        expect(stateOf(fake)).toEqual(stateOf(reference));
        expect(activePrices(fake)).toHaveLength(1);
        expect(activeLinks(fake)).toHaveLength(1);
        expect(await planFor(fake, want)).toEqual([]);
      }
      expect(total).toBeGreaterThan(0);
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
      const link = only(activeLinks(fake));
      fake.sell(link.id, 3);
      link.paymentMethodTypes = observed;
      const first = await sync(fake);
      expect(first.map((a) => a.kind)).toEqual(['updateLink']);
      expect(only(activeLinks(fake))).toMatchObject({
        id: link.id,
        count: 3,
        paymentMethodTypes: ['card', 'cashapp'],
      });
      expect(await planFor(fake, desired)).toEqual([]);
      expect(await writesDuring(fake, () => sync(fake))).toBe(0);
    },
  );
});

describe('a link whose waiver setting differs from the file', () => {
  it('is replaced by one with the waiver, keeping the sold count, and then plans nothing', async () => {
    const fake = await synced();
    const old = only(activeLinks(fake));
    fake.sell(old.id, 3);
    old.termsRequired = false;
    await sync(fake);
    expect(fake.state.links.get(old.id)?.active).toBe(false);
    expect(only(activeLinks(fake))).toMatchObject({
      termsRequired: true,
      paymentMethodTypes: ['card', 'cashapp'],
      limit: 47,
      metadata: { carried_sales: '3' },
    });
    expect(await planFor(fake, desired)).toEqual([]);
    expect(await writesDuring(fake, () => sync(fake))).toBe(0);
  });
});

describe('a price change in the file', () => {
  it('makes a new price that holds the key and keeps one active price and link', async () => {
    const fake = await synced();
    const oldPrice = only(activePrices(fake));
    const oldLink = only(activeLinks(fake));
    fake.sell(oldLink.id, 3);
    await sync(fake, repriced);
    const price = only(activePrices(fake));
    const link = only(activeLinks(fake));
    expect(price).toMatchObject({
      amount: 7000,
      lookupKey: desired.price.lookupKey,
    });
    expect(fake.state.prices.get(oldPrice.id)).toMatchObject({
      active: false,
      lookupKey: null,
    });
    expect(link).toMatchObject({
      priceId: price.id,
      limit: 47,
      metadata: { workshop: desired.price.lookupKey, carried_sales: '3' },
    });
    expect(fake.state.links.get(oldLink.id)?.active).toBe(false);
    expect(only(activePromos(fake)).couponId).toBe(
      repriced.earlyBird?.couponId,
    );
    expect(await planFor(fake, repriced)).toEqual([]);
    expect(await writesDuring(fake, () => sync(fake, repriced))).toBe(0);
  });

  it('puts the price back with the earlier sales still counted', async () => {
    const fake = await synced();
    fake.sell(only(activeLinks(fake)).id, 3);
    await sync(fake, repriced);
    fake.sell(only(activeLinks(fake)).id, 2);
    await sync(fake, desired);
    expect(only(activePrices(fake))).toMatchObject({ amount: 6500 });
    expect(only(activeLinks(fake))).toMatchObject({ limit: 45 });
    expect(await planFor(fake, desired)).toEqual([]);
  });
});

describe('a price change that stops after the old link is closed', () => {
  it('leaves no active link, then converges with the sold places counted once', async () => {
    const fake = await synced();
    const oldLink = only(activeLinks(fake));
    fake.sell(oldLink.id, 3);
    const actions = await planFor(fake, repriced);
    const closing = actions.findIndex((a) => a.kind === 'deactivateLink');
    expect(actions[closing]).toMatchObject({ link: { id: oldLink.id } });
    fake.crashAfter(closing + 1);
    await expect(sync(fake, repriced)).rejects.toThrow('crashed');
    fake.crashAfter(Infinity);
    expect(activeLinks(fake)).toHaveLength(0);
    await sync(fake, repriced);
    expect(only(activeLinks(fake))).toMatchObject({
      limit: 47,
      metadata: { carried_sales: '3' },
    });
    expect(await writesDuring(fake, () => sync(fake, repriced))).toBe(0);
  });
});

describe('the early bird', () => {
  it('is wound down when the file drops it, and the coupon is kept', async () => {
    const fake = await synced();
    await sync(fake, withoutEarlyBird);
    expect(activePromos(fake)).toHaveLength(0);
    expect(fake.state.coupons.size).toBe(1);
    expect(only(activeLinks(fake)).allowPromotionCodes).toBe(false);
    expect(await planFor(fake, withoutEarlyBird)).toEqual([]);
  });
});

describe('a sold-out link', () => {
  it('is neither reactivated nor duplicated', async () => {
    const fake = await synced();
    const link = only(activeLinks(fake));
    fake.sell(link.id, 50);
    expect(await writesDuring(fake, () => sync(fake))).toBe(0);
    expect(fake.state.links.size).toBe(1);
    expect(fake.state.links.get(link.id)?.active).toBe(false);
  });

  it('gets no new link at a new price when nothing is left to sell', async () => {
    const fake = await synced();
    fake.sell(only(activeLinks(fake)).id, 50);
    await sync(fake, repriced);
    expect(activeLinks(fake)).toHaveLength(0);
    expect(fake.state.links.size).toBe(1);
    expect(await planFor(fake, repriced)).toEqual([]);
  });
});
