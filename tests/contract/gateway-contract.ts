import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { StripeGateway } from '../../src/stripe/gateway';

export interface ContractRun {
  readonly gateway: StripeGateway;
  /** Names unique to this run. Each case adds its own suffix. */
  readonly ids: {
    readonly product: string;
    readonly lookupKey: string;
    readonly couponId: string;
    readonly code: string;
  };
  cleanup(): Promise<void>;
  /** Real Stripe lists can lag a write. Re-read until `ready` holds, within a bound. */
  settle?<T>(read: () => Promise<T>, ready: (value: T) => boolean): Promise<T>;
}

const NOW = Math.floor(Date.now() / 1000);
const DAY = 86_400;
const REDEEM_BY = NOW + 60 * DAY;
const EXPIRES_AT = NOW + 30 * DAY;

const refused = async (attempt: () => Promise<unknown>) => attempt();

/**
 * The gateway as Stripe documents it. The same cases run on the fake and on the
 * real gateway in the sandbox, so the fake cannot drift without a case failing.
 */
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
    const settle = <T>(read: () => Promise<T>, ready: (v: T) => boolean) =>
      run.settle === undefined ? read() : run.settle(read, ready);

    const prices = (filter: Parameters<StripeGateway['listPrices']>[0]) =>
      settle(
        () => g().listPrices(filter),
        () => true,
      );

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
      allowPromotionCodes: true,
      automaticTax: false as const,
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

    const linkById = async (id: string, ready: (l: unknown) => boolean) => {
      const links = await settle(
        () => g().listLinks(),
        (all) => ready(all.find((l) => l.id === id)),
      );
      return links.find((l) => l.id === id);
    };

    async function coupon(redeemBy = REDEEM_BY) {
      const names = fresh();
      await g().createCoupon({
        id: names.couponId,
        amountOff: 1500,
        currency: 'usd',
        redeemBy,
      });
      return names;
    }

    const promoInput = (names: { code: string; couponId: string }) => ({
      code: names.code,
      couponId: names.couponId,
      expiresAt: EXPIRES_AT,
      workshop: 'contract-test',
    });

    const activePromo = (id: string) =>
      settle(
        () => g().listActivePromoCodes(),
        (all) => all.some((p) => p.id === id),
      ).then((all) => all.find((p) => p.id === id));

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
        });
      });

      it('reads an updated name back', async () => {
        const names = await product();
        await g().updateProduct(names.product, { name: 'contract-test two' });
        expect(await g().getProduct(names.product)).toEqual({
          id: names.product,
          name: 'contract-test two',
        });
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
        const found = await linkById(made.linkId, (l) => l !== undefined);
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
          allowPromotionCodes: true,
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
        const found = await linkById(made.linkId, (l) => l !== undefined);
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
        const found = await linkById(
          made.linkId,
          (l) => (l as { active?: boolean } | undefined)?.active === false,
        );
        expect(found?.active).toBe(false);
        expect(found?.limit).toBe(5);
      });
    });

    describe('coupons', () => {
      it('has no coupon that was never created', async () => {
        const names = fresh();
        expect(await g().getCoupon(names.couponId)).toBeUndefined();
      });

      it('reads a created coupon back', async () => {
        const names = await coupon();
        expect(await g().getCoupon(names.couponId)).toEqual({
          id: names.couponId,
          amountOff: 1500,
          currency: 'usd',
          redeemBy: REDEEM_BY,
        });
      });

      it('refuses a second coupon with the same id and keeps the first', async () => {
        const names = await coupon();
        await expect(
          refused(() =>
            g().createCoupon({
              id: names.couponId,
              amountOff: 900,
              currency: 'usd',
              redeemBy: REDEEM_BY,
            }),
          ),
        ).rejects.toThrow();
        expect(await g().getCoupon(names.couponId)).toEqual({
          id: names.couponId,
          amountOff: 1500,
          currency: 'usd',
          redeemBy: REDEEM_BY,
        });
      });
    });

    describe('promotion codes', () => {
      it('reads a created promotion code back among the active ones', async () => {
        const names = await coupon();
        const created = await g().createPromoCode(promoInput(names));
        expect(await activePromo(created.id)).toEqual({
          id: created.id,
          code: names.code,
          active: true,
          couponId: names.couponId,
          expiresAt: EXPIRES_AT,
          workshop: 'contract-test',
        });
      });

      it('refuses a second active code with the same text, whatever the case', async () => {
        const names = await coupon();
        const first = await g().createPromoCode(promoInput(names));
        await expect(
          refused(() => g().createPromoCode(promoInput(names))),
        ).rejects.toThrow();
        await expect(
          refused(() =>
            g().createPromoCode({
              ...promoInput(names),
              code: names.code.toLowerCase(),
            }),
          ),
        ).rejects.toThrow();
        const active = await settle(
          () => g().listActivePromoCodes(),
          (all) => all.some((p) => p.id === first.id),
        );
        expect(
          active
            .filter((p) => p.code.toLowerCase() === names.code.toLowerCase())
            .map((p) => p.id),
        ).toEqual([first.id]);
      });

      it('lets the text be used again once the old code is deactivated', async () => {
        const names = await coupon();
        const first = await g().createPromoCode(promoInput(names));
        await g().deactivatePromoCode(first.id);
        const second = await g().createPromoCode(promoInput(names));
        expect(second.id).not.toBe(first.id);
        const active = await settle(
          () => g().listActivePromoCodes(),
          (all) =>
            all.some((p) => p.id === second.id) &&
            all.every((p) => p.id !== first.id),
        );
        expect(
          active.filter((p) => p.code === names.code).map((p) => p.id),
        ).toEqual([second.id]);
      });

      it('refuses a code that expires after its coupon and creates nothing', async () => {
        const names = await coupon(REDEEM_BY);
        await expect(
          refused(() =>
            g().createPromoCode({
              ...promoInput(names),
              expiresAt: REDEEM_BY + DAY,
            }),
          ),
        ).rejects.toThrow();
        const ok = await g().createPromoCode(promoInput(names));
        const active = await settle(
          () => g().listActivePromoCodes(),
          (all) => all.some((p) => p.id === ok.id),
        );
        expect(
          active.filter((p) => p.couponId === names.couponId).map((p) => p.id),
        ).toEqual([ok.id]);
      });

      it('refuses a code for a coupon that does not exist', async () => {
        const names = fresh();
        await expect(
          refused(() => g().createPromoCode(promoInput(names))),
        ).rejects.toThrow();
      });
    });
  });
}
