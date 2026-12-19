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
      code: 'EARLY1',
      active,
      couponId: 'c1',
      expiresAt: 100,
      workshop: 'lk',
    });

  it('lists only the active codes, and drops a code once it is deactivated', async () => {
    const fake = new FakeStripe();
    seeded(fake, true);
    expect((await fake.listActivePromoCodes()).map((p) => p.id)).toEqual([
      'promo_1',
    ]);
    await fake.deactivatePromoCode('promo_1');
    expect(await fake.listActivePromoCodes()).toEqual([]);
    expect(fake.state.promos.get('promo_1')?.active).toBe(false);
  });

  it('does not list a code that is already inactive', async () => {
    const fake = new FakeStripe();
    seeded(fake, false);
    expect(await fake.listActivePromoCodes()).toEqual([]);
  });

  it('has no way to make a coupon or a promotion code', () => {
    const fake = new FakeStripe() as unknown as Record<string, unknown>;
    expect(fake.createCoupon).toBeUndefined();
    expect(fake.createPromoCode).toBeUndefined();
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
