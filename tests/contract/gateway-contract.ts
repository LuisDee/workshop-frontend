import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkoutCollection } from '../../src/stripe/desired';
import type { StripeGateway } from '../../src/stripe/gateway';

export interface ContractRun {
  readonly gateway: StripeGateway;
  readonly ids: {
    readonly product: string;
    readonly lookupKey: string;
    readonly couponId: string;
    readonly code: string;
  };
  seedPromoCode(names: { couponId: string; code: string }): Promise<{
    id: string;
  }>;
  cleanup(): Promise<void>;
}

const refused = async (attempt: () => Promise<unknown>) => attempt();

export function gatewayContract(label: string, make: () => ContractRun) {
  describe(`gateway contract: ${label}`, () => {
    let run: ContractRun;
    let started = false;
    let serial = 0;

    beforeAll(() => {
      run = make();
      started = true;
    });
    afterAll(async () => {
      if (started) await run.cleanup();
    });

    const g = () => run.gateway;
    const fresh = () => {
      serial += 1;
      const tag = String(serial);
      return {
        product: `${run.ids.product}-${tag}`,
        lookupKey: `${run.ids.lookupKey}-${tag}`,
        couponId: `${run.ids.couponId}-${tag}`,
        code: `${run.ids.code}${tag}X`,
      };
    };
    const prices = (filter: Parameters<StripeGateway['listPrices']>[0]) =>
      g().listPrices(filter);

    async function product() {
      const names = fresh();
      await g().createProduct({ id: names.product, name: 'contract-test' });
      return names;
    }

    async function price(amount = 6500) {
      const names = await product();
      const created = await g().createPrice({
        productId: names.product,
        amount,
        currency: 'usd',
        lookupKey: names.lookupKey,
        transferLookupKey: false,
      });
      return { ...names, priceId: created.id };
    }

    const linkSettings = {
      redirectUrl: 'https://example.com/thanks',
      inactiveMessage: 'contract-test sold out',
      allowPromotionCodes: false,
      automaticTax: false as const,
      termsRequired: true,
      ...checkoutCollection('contract'),
      paymentMethodTypes: ['card', 'cashapp'],
      metadata: { contract: 'one' },
    };

    async function link(limit = 5) {
      const made = await price();
      const created = await g().createLink({
        ...linkSettings,
        priceId: made.priceId,
        limit,
      });
      return { ...made, linkId: created.id };
    }

    const linkById = async (id: string) => {
      const links = await g().listLinks();
      return links.find((l) => l.id === id);
    };

    const activePromo = (id: string) =>
      g()
        .listActivePromoCodes()
        .then((all) => all.find((p) => p.id === id));

    describe('account', () => {
      it('names an account id', async () => {
        const account = await g().account();
        expect(account.id).toMatch(/^acct_/);
      });
    });

    describe('products', () => {
      it('has no product that was never created', async () => {
        const names = fresh();
        expect(await g().getProduct(names.product)).toBeUndefined();
      });

      it('reads a created product back under the id it was given', async () => {
        const names = fresh();
        const created = await g().createProduct({
          id: names.product,
          name: 'contract-test one',
        });
        expect(created).toEqual({ id: names.product });
        expect(await g().getProduct(names.product)).toEqual({
          id: names.product,
          name: 'contract-test one',
          active: true,
        });
      });

      it('reads an updated name back', async () => {
        const names = await product();
        await g().updateProduct(names.product, {
          name: 'contract-test two',
          active: true,
        });
        expect(await g().getProduct(names.product)).toEqual({
          id: names.product,
          name: 'contract-test two',
          active: true,
        });
      });

      it('reads a product as inactive after it is archived, and active again after it is restored', async () => {
        const names = await product();
        await g().updateProduct(names.product, {
          name: 'contract-test',
          active: false,
        });
        expect((await g().getProduct(names.product))?.active).toBe(false);
        await g().updateProduct(names.product, {
          name: 'contract-test',
          active: true,
        });
        expect((await g().getProduct(names.product))?.active).toBe(true);
      });

      it('refuses a second product with the same id and keeps the first', async () => {
        const names = await product();
        await expect(
          refused(() =>
            g().createProduct({
              id: names.product,
              name: 'contract-test again',
            }),
          ),
        ).rejects.toThrow();
        expect(await g().getProduct(names.product)).toEqual({
          id: names.product,
          name: 'contract-test',
          active: true,
        });
      });
    });

    describe('prices', () => {
      it('reads a created price back', async () => {
        const made = await price(6500);
        const found = (await prices({ product: made.product })).find(
          (p) => p.id === made.priceId,
        );
        expect(found).toEqual({
          id: made.priceId,
          productId: made.product,
          amount: 6500,
          currency: 'usd',
          lookupKey: made.lookupKey,
          active: true,
        });
      });

      it('keeps the amount when the price is deactivated and activated again', async () => {
        const made = await price(6500);
        await g().setPriceActive(made.priceId, false);
        const off = await prices({ product: made.product, active: false });
        expect(off.map((p) => [p.id, p.amount, p.active])).toEqual([
          [made.priceId, 6500, false],
        ]);
        await g().setPriceActive(made.priceId, true);
        const on = await prices({ product: made.product, active: true });
        expect(on.map((p) => [p.id, p.amount, p.active])).toEqual([
          [made.priceId, 6500, true],
        ]);
      });

      it('moves a lookup key to a new price and leaves the old price its amount', async () => {
        const made = await price(6500);
        const next = await g().createPrice({
          productId: made.product,
          amount: 7000,
          currency: 'usd',
          lookupKey: made.lookupKey,
          transferLookupKey: true,
        });
        const holders = await prices({ lookupKey: made.lookupKey });
        expect(holders.map((p) => [p.id, p.amount])).toEqual([[next.id, 7000]]);
        const all = await prices({ product: made.product });
        const old = all.find((p) => p.id === made.priceId);
        expect(old).toEqual({
          id: made.priceId,
          productId: made.product,
          amount: 6500,
          currency: 'usd',
          lookupKey: null,
          active: true,
        });
      });

      it('refuses a held lookup key without the transfer and changes nothing', async () => {
        const made = await price(6500);
        await expect(
          refused(() =>
            g().createPrice({
              productId: made.product,
              amount: 7000,
              currency: 'usd',
              lookupKey: made.lookupKey,
              transferLookupKey: false,
            }),
          ),
        ).rejects.toThrow();
        const holders = await prices({ lookupKey: made.lookupKey });
        expect(holders.map((p) => [p.id, p.amount])).toEqual([
          [made.priceId, 6500],
        ]);
        const all = await prices({ product: made.product });
        expect(all.map((p) => p.id)).toEqual([made.priceId]);
      });

      it('lists only the prices that match the filters', async () => {
        const made = await price(6500);
        const other = await price(4000);
        const mine = await prices({ product: made.product });
        expect(mine.map((p) => p.id)).toEqual([made.priceId]);
        const byKey = await prices({ lookupKey: other.lookupKey });
        expect(byKey.map((p) => p.id)).toEqual([other.priceId]);
        await g().setPriceActive(made.priceId, false);
        const inactive = await prices({ product: made.product, active: true });
        expect(inactive).toEqual([]);
      });
    });

    describe('payment links', () => {
      it('reads a created link back as it was written', async () => {
        const made = await link(5);
        const found = await linkById(made.linkId);
        expect(found).toMatchObject({
          id: made.linkId,
          active: true,
          priceId: made.priceId,
          quantity: 1,
          adjustableQuantityEnabled: false,
          limit: 5,
          count: 0,
          redirectUrl: 'https://example.com/thanks',
          inactiveMessage: 'contract-test sold out',
          allowPromotionCodes: false,
          automaticTax: false,
          metadata: { contract: 'one' },
        });
        expect(found?.url).toMatch(/^https:\/\/\S+$/);
      });

      it('reads changed settings back and merges metadata', async () => {
        const made = await link(5);
        await g().updateLink(made.linkId, {
          limit: 8,
          redirectUrl: 'https://example.com/other',
          inactiveMessage: 'contract-test closed',
          allowPromotionCodes: false,
          metadata: { extra: 'two' },
        });
        const found = await linkById(made.linkId);
        expect(found).toMatchObject({
          id: made.linkId,
          active: true,
          limit: 8,
          redirectUrl: 'https://example.com/other',
          inactiveMessage: 'contract-test closed',
          allowPromotionCodes: false,
          automaticTax: false,
          metadata: { contract: 'one', extra: 'two' },
        });
      });

      it('reads a link as inactive after it is switched off', async () => {
        const made = await link(5);
        await g().updateLink(made.linkId, { active: false });
        const found = await linkById(made.linkId);
        expect(found?.active).toBe(false);
        expect(found?.limit).toBe(5);
      });
    });

    describe('two links on two prices', () => {
      it('keeps each link on its own price, limit and tier', async () => {
        const names = await product();
        const early = await g().createPrice({
          productId: names.product,
          amount: 5000,
          currency: 'usd',
          lookupKey: `${names.lookupKey}-early`,
          transferLookupKey: false,
        });
        const standard = await g().createPrice({
          productId: names.product,
          amount: 6500,
          currency: 'usd',
          lookupKey: names.lookupKey,
          transferLookupKey: false,
        });
        const first = await g().createLink({
          ...linkSettings,
          priceId: early.id,
          limit: 49,
          metadata: { workshop: names.lookupKey, tier: 'early' },
        });
        const second = await g().createLink({
          ...linkSettings,
          priceId: standard.id,
          limit: 1,
          metadata: { workshop: names.lookupKey, tier: 'standard' },
        });
        expect(await linkById(first.id)).toMatchObject({
          priceId: early.id,
          limit: 49,
          metadata: { tier: 'early' },
        });
        expect(await linkById(second.id)).toMatchObject({
          priceId: standard.id,
          limit: 1,
          metadata: { tier: 'standard' },
        });
      });

      it('lowers one limit and raises the other, and reads both back', async () => {
        const one = await link(49);
        const two = await link(1);
        await g().updateLink(one.linkId, { limit: 48 });
        await g().updateLink(two.linkId, { limit: 2 });
        expect((await linkById(one.linkId))?.limit).toBe(48);
        expect((await linkById(two.linkId))?.limit).toBe(2);
      });
    });

    describe('link at checkout', () => {
      const present = async () => {
        const state = await g().getLinkAtCheckout();
        if (state.kind !== 'present') throw new Error('no link configuration');
        return state;
      };

      it('reads the default configuration with its other methods', async () => {
        const state = await present();
        expect(state.configId).toMatch(/^pmc_/);
        expect(['on', 'off']).toContain(state.value);
        expect(state.others).not.toHaveProperty('link');
      });

      it('switches Link off, leaves every other method alone, and does it twice', async () => {
        const before = await present();
        await g().switchLinkOff(before.configId, before.others);
        const once = await present();
        expect(once.value).toBe('off');
        expect(once.others).toEqual(before.others);
        await g().switchLinkOff(once.configId, once.others);
        expect(await present()).toEqual(once);
      });
    });

    describe('promotion codes', () => {
      it('lists a promotion code made outside the sync among the active ones, and holds no code value', async () => {
        const names = fresh();
        const made = await run.seedPromoCode(names);
        const seen = await activePromo(made.id);
        expect(seen).toMatchObject({
          id: made.id,
          active: true,
          couponId: names.couponId,
        });
        expect(Object.keys(seen ?? {})).not.toContain('code');
        expect(JSON.stringify(seen)).not.toContain(names.code);
      });

      it('no longer lists a code once it is deactivated', async () => {
        const names = fresh();
        const made = await run.seedPromoCode(names);
        await g().setPromoCodeActive(made.id, false);
        expect(await activePromo(made.id)).toBeUndefined();
      });

      it('opens a deactivated code again', async () => {
        const names = fresh();
        const made = await run.seedPromoCode(names);
        await g().setPromoCodeActive(made.id, false);
        await g().setPromoCodeActive(made.id, true);
        expect(await activePromo(made.id)).toMatchObject({ id: made.id });
      });
    });

    describe('the test booking coupon', () => {
      it('reads a coupon back with its terms, and a missing one as undefined', async () => {
        const names = await product();
        expect(await g().getCoupon(names.couponId)).toBeUndefined();
        await g().createCoupon({
          id: names.couponId,
          productId: names.product,
          maxRedemptions: 4,
          workshop: names.lookupKey,
        });
        expect(await g().getCoupon(names.couponId)).toEqual({
          id: names.couponId,
          percentOff: 100,
          appliesToProducts: [names.product],
          maxRedemptions: 4,
          timesRedeemed: 0,
          valid: true,
          managed: true,
          workshop: names.lookupKey,
        });
      });

      it('makes a code of the coupon with no name given, capped and expiring', async () => {
        const names = await product();
        await g().createCoupon({
          id: names.couponId,
          productId: names.product,
          maxRedemptions: 4,
          workshop: names.lookupKey,
        });
        const expiresAt = Math.floor(Date.now() / 1000) + 3600;
        const made = await g().createPromoCode({
          couponId: names.couponId,
          maxRedemptions: 4,
          expiresAt,
          workshop: names.lookupKey,
        });
        expect(await g().listPromoCodes({ coupon: names.couponId })).toEqual([
          {
            id: made.id,
            active: true,
            couponId: names.couponId,
            couponManaged: true,
            expiresAt,
            maxRedemptions: 4,
            timesRedeemed: 0,
            workshop: names.lookupKey,
          },
        ]);
      });

      it('deletes a coupon', async () => {
        const names = await product();
        await g().createCoupon({
          id: names.couponId,
          productId: names.product,
          maxRedemptions: 1,
          workshop: names.lookupKey,
        });
        await g().deleteCoupon(names.couponId);
        expect((await g().getCoupon(names.couponId))?.valid ?? false).toBe(
          false,
        );
      });
    });
  });
}
