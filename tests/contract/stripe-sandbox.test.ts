import Stripe from 'stripe';
import { inject } from 'vitest';
import {
  checkEnvironment,
  PINNED_ACCOUNTS,
  scrubKeys,
} from '../../src/env/guard';
import { API_VERSION, createRealGateway } from '../../src/stripe/real';
import { gatewayContract, type ContractRun } from './gateway-contract';

declare module 'vitest' {
  export interface ProvidedContext {
    stripeSecretKey: string;
  }
}

function sandboxRun(): ContractRun {
  const key = inject('stripeSecretKey');
  const guard = checkEnvironment({
    environment: 'test',
    offline: true,
    stripeSecretKey: key,
    stripeAccountId: PINNED_ACCOUNTS.test,
  });
  if (key === '' || !guard.ok) {
    throw new Error(
      scrubKeys(
        key === ''
          ? 'STRIPE_SECRET_KEY is not set'
          : guard.ok
            ? ''
            : guard.message,
        key,
      ),
    );
  }

  const client = new Stripe(key, { apiVersion: API_VERSION });
  const real = createRealGateway(key, client);
  const made = {
    products: new Set<string>(),
    prices: new Set<string>(),
    links: new Set<string>(),
    promos: new Set<string>(),
    coupons: new Set<string>(),
  };
  const run = `contract-${Date.now().toString(36)}`;

  const gateway: ContractRun['gateway'] = {
    ...real,
    get writeCalls() {
      return real.writeCalls;
    },
    createProduct: async (input) => {
      const out = await real.createProduct(input);
      made.products.add(out.id);
      return out;
    },
    createPrice: async (input) => {
      const out = await real.createPrice(input);
      made.prices.add(out.id);
      return out;
    },
    createLink: async (input) => {
      const out = await real.createLink(input);
      made.links.add(out.id);
      return out;
    },
    createCoupon: async (input) => {
      const out = await real.createCoupon(input);
      made.coupons.add(out.id);
      return out;
    },
    deleteCoupon: async (id) => {
      await real.deleteCoupon(id);
      made.coupons.delete(id);
    },
    createPromoCode: async (input) => {
      const out = await real.createPromoCode(input);
      made.promos.add(out.id);
      return out;
    },
  };

  return {
    gateway,
    async seedPromoCode(names) {
      await client.coupons.create({
        id: names.couponId,
        amount_off: 1500,
        currency: 'usd',
        duration: 'once',
      });
      made.coupons.add(names.couponId);
      const promo = await client.promotionCodes.create({
        promotion: { type: 'coupon', coupon: names.couponId },
        code: names.code,
        metadata: { workshop: 'contract-test' },
      });
      made.promos.add(promo.id);
      return { id: promo.id };
    },
    ids: {
      product: `contract-test-${run}`,
      lookupKey: `contract-test-${run}`,
      couponId: `contract-test-${run}`,
      code: `CONTRACT${run.replaceAll('-', '').toUpperCase()}`,
    },
    async cleanup() {
      const ids = {
        links: [...made.links],
        promos: [...made.promos],
        prices: [...made.prices],
        products: [...made.products],
        coupons: [...made.coupons],
      };
      for (const id of ids.links) {
        await client.paymentLinks.update(id, { active: false });
      }
      for (const id of ids.promos) {
        await client.promotionCodes.update(id, { active: false });
      }
      for (const id of ids.prices) {
        await client.prices.update(id, { active: false });
      }
      for (const id of ids.products) {
        await client.products.update(id, { active: false });
      }
      for (const id of ids.coupons) {
        await client.coupons.del(id);
      }
      console.log(
        `sandbox run ${run}: archived or deleted ${JSON.stringify(ids)}`,
      );
    },
  };
}

gatewayContract('real gateway in the Stripe sandbox', sandboxRun);
