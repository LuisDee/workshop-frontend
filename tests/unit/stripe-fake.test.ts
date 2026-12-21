import { describe, expect, it } from 'vitest';
import { checkoutCollection } from '../../src/stripe/desired';
import { FakeStripe } from '../../src/stripe/fake';

async function withPrice(fake: FakeStripe, lookupKey = 'lk') {
  await fake.createProduct({ id: 'prod', name: 'Workshop' });
  return fake.createPrice({
    productId: 'prod',
    amount: 6500,
    currency: 'usd',
    lookupKey,
    transferLookupKey: false,
  });
}

describe('the fake refuses what Stripe refuses', () => {
  it('a second price cannot take a lookup key that is held', async () => {
    const fake = new FakeStripe();
    await withPrice(fake);
    await expect(
      (async () =>
        fake.createPrice({
          productId: 'prod',
          amount: 7000,
          currency: 'usd',
          lookupKey: 'lk',
          transferLookupKey: false,
        }))(),
    ).rejects.toThrow(/lookup key lk is taken/);
  });

  it('a lookup key moves to the new price when the caller asks for the transfer', async () => {
    const fake = new FakeStripe();
    const first = await withPrice(fake);
    const second = await fake.createPrice({
      productId: 'prod',
      amount: 7000,
      currency: 'usd',
      lookupKey: 'lk',
      transferLookupKey: true,
    });
    const held = await fake.listPrices({ lookupKey: 'lk' });
    expect(held.map((p) => p.id)).toEqual([second.id]);
    expect(fake.state.prices.get(first.id)?.lookupKey).toBeNull();
  });

  it('a product id is used once', async () => {
    const fake = new FakeStripe();
    await withPrice(fake);
    await expect(
      (async () => fake.createProduct({ id: 'prod', name: 'Again' }))(),
    ).rejects.toThrow(/already exists/);
  });
});

describe('promotion codes in the fake', () => {
  const seeded = (fake: FakeStripe, active: boolean) =>
    fake.state.promos.set('promo_1', {
      id: 'promo_1',
      active,
      couponId: 'c1',
      couponManaged: false,
      workshop: null,
      expiresAt: 100,
      maxRedemptions: null,
      timesRedeemed: 0,
    });

  it('lists only the active codes, and drops a code once it is deactivated', async () => {
    const fake = new FakeStripe();
    seeded(fake, true);
    expect((await fake.listActivePromoCodes()).map((p) => p.id)).toEqual([
      'promo_1',
    ]);
    await fake.setPromoCodeActive('promo_1', false);
    expect(await fake.listActivePromoCodes()).toEqual([]);
    expect(fake.state.promos.get('promo_1')?.active).toBe(false);
  });

  it('does not list a code that is already inactive', async () => {
    const fake = new FakeStripe();
    seeded(fake, false);
    expect(await fake.listActivePromoCodes()).toEqual([]);
  });

  it('makes a 100% coupon and a code of it, with no value to name', async () => {
    const fake = new FakeStripe();
    await fake.createProduct({ id: 'prod', name: 'W' });
    await fake.createCoupon({
      id: 'c1',
      productId: 'prod',
      maxRedemptions: 3,
      workshop: 'lk',
    });
    expect(await fake.getCoupon('c1')).toEqual({
      id: 'c1',
      percentOff: 100,
      appliesToProducts: ['prod'],
      maxRedemptions: 3,
      timesRedeemed: 0,
      valid: true,
      managed: true,
      workshop: 'lk',
    });
    const { id } = await fake.createPromoCode({
      couponId: 'c1',
      maxRedemptions: 3,
      expiresAt: 100,
      workshop: 'lk',
    });
    expect(await fake.listPromoCodes({ coupon: 'c1' })).toEqual([
      {
        id,
        active: true,
        couponId: 'c1',
        couponManaged: true,
        workshop: 'lk',
        expiresAt: 100,
        maxRedemptions: 3,
        timesRedeemed: 0,
      },
    ]);
  });

  it('refuses a second coupon with the same id, and a code allowing more than its coupon', async () => {
    const fake = new FakeStripe();
    await fake.createProduct({ id: 'prod', name: 'W' });
    await fake.createCoupon({
      id: 'c1',
      productId: 'prod',
      maxRedemptions: 3,
      workshop: 'lk',
    });
    expect(() =>
      fake.createCoupon({
        id: 'c1',
        productId: 'prod',
        maxRedemptions: 3,
        workshop: 'lk',
      }),
    ).toThrow(/already exists/);
    expect(() =>
      fake.createPromoCode({
        couponId: 'c1',
        maxRedemptions: 4,
        expiresAt: 1,
        workshop: 'lk',
      }),
    ).toThrow(/more than its coupon/);
  });

  it('closes a code when it is used up and will not open it again', async () => {
    const fake = new FakeStripe();
    await fake.createProduct({ id: 'prod', name: 'W' });
    await fake.createCoupon({
      id: 'c1',
      productId: 'prod',
      maxRedemptions: 1,
      workshop: 'lk',
    });
    const { id } = await fake.createPromoCode({
      couponId: 'c1',
      maxRedemptions: 1,
      expiresAt: 100,
      workshop: 'lk',
    });
    fake.redeemPromo(id);
    expect(fake.state.promos.get(id)?.active).toBe(false);
    expect(() => fake.setPromoCodeActive(id, true)).toThrow(/used up/);
  });

  it('takes the codes of a coupon with it when the coupon is deleted', async () => {
    const fake = new FakeStripe();
    await fake.createProduct({ id: 'prod', name: 'W' });
    await fake.createCoupon({
      id: 'c1',
      productId: 'prod',
      maxRedemptions: 1,
      workshop: 'lk',
    });
    await fake.createPromoCode({
      couponId: 'c1',
      maxRedemptions: 1,
      expiresAt: 1,
      workshop: 'lk',
    });
    await fake.deleteCoupon('c1');
    expect(await fake.getCoupon('c1')).toBeUndefined();
    expect(await fake.listPromoCodes({ coupon: 'c1' })).toEqual([]);
  });
});

describe('links in the fake', () => {
  it('keep the payment methods as created and change them on update', async () => {
    const fake = new FakeStripe();
    const price = await withPrice(fake);
    const { id } = await fake.createLink({
      priceId: price.id,
      limit: 5,
      redirectUrl: 'https://r.example/t',
      inactiveMessage: 'm',
      allowPromotionCodes: false,
      automaticTax: false,
      termsRequired: true,
      ...checkoutCollection('k'),
      paymentMethodTypes: ['card', 'cashapp'],
      metadata: {},
    });
    expect((await fake.listLinks())[0]?.paymentMethodTypes).toEqual([
      'card',
      'cashapp',
    ]);
    await fake.updateLink(id, { paymentMethodTypes: ['card'] });
    expect((await fake.listLinks())[0]?.paymentMethodTypes).toEqual(['card']);
  });

  it.each([true, false])(
    'keep termsRequired=%s as created',
    async (termsRequired) => {
      const fake = new FakeStripe();
      const price = await withPrice(fake);
      const { id } = await fake.createLink({
        priceId: price.id,
        limit: 5,
        redirectUrl: 'https://r.example/t',
        inactiveMessage: 'm',
        allowPromotionCodes: false,
        automaticTax: false,
        termsRequired,
        ...checkoutCollection('k'),
        paymentMethodTypes: ['card', 'cashapp'],
        metadata: {},
      });
      const listed = await fake.listLinks();
      expect(listed.find((l) => l.id === id)?.termsRequired).toBe(
        termsRequired,
      );
    },
  );
});
