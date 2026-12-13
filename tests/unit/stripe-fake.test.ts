import { describe, expect, it } from 'vitest';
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

const promo = (code: string, expiresAt = 100) => ({
  code,
  couponId: 'c1',
  expiresAt,
  workshop: 'lk',
});

async function withCoupon(fake: FakeStripe, redeemBy = 100) {
  await fake.createCoupon({
    id: 'c1',
    amountOff: 1500,
    currency: 'usd',
    redeemBy,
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

  it('a coupon id is used once', async () => {
    const fake = new FakeStripe();
    await withCoupon(fake);
    await expect(withCoupon(fake)).rejects.toThrow(/coupon c1 already exists/);
  });

  it('a promotion code text is unique among active codes, whatever the case', async () => {
    const fake = new FakeStripe();
    await withCoupon(fake);
    await fake.createPromoCode(promo('EARLY1'));
    await expect(
      (async () => fake.createPromoCode(promo('early1')))(),
    ).rejects.toThrow(/promotion code early1 is active/);
  });

  it('a promotion code text can be used again once the old code is inactive', async () => {
    const fake = new FakeStripe();
    await withCoupon(fake);
    const old = await fake.createPromoCode(promo('EARLY1'));
    await fake.deactivatePromoCode(old.id);
    const again = await fake.createPromoCode(promo('EARLY1'));
    const active = await fake.listActivePromoCodes();
    expect(active.map((p) => [p.id, p.code])).toEqual([[again.id, 'EARLY1']]);
    expect(again.id).not.toBe(old.id);
  });

  it('a promotion code cannot outlive its coupon', async () => {
    const fake = new FakeStripe();
    await withCoupon(fake, 100);
    await expect(
      (async () => fake.createPromoCode(promo('EARLY1', 101)))(),
    ).rejects.toThrow(/expires_at is after the coupon redeem_by/);
    const created = await fake.createPromoCode(promo('EARLY1', 100));
    const active = await fake.listActivePromoCodes();
    expect(active).toMatchObject([
      { id: created.id, code: 'EARLY1', couponId: 'c1', expiresAt: 100 },
    ]);
  });

  it('a promotion code needs a coupon that exists', async () => {
    const fake = new FakeStripe();
    await expect(
      (async () => fake.createPromoCode(promo('EARLY1')))(),
    ).rejects.toThrow(/no coupon c1/);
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
