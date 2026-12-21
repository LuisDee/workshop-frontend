import { describe, expect, it } from 'vitest';
import { checkoutCollection } from '../../src/stripe/desired';
import { apply } from '../../src/stripe/apply';
import type { Observed } from '../../src/stripe/model';
import { plan } from '../../src/stripe/plan';
import { createRealGateway, type StripeClient } from '../../src/stripe/real';
import { desired, desiredAfter } from './stripe-support';

const key = ['rk', 'test', 'BODYBODYBODY1234567890'].join('_');

type Call = [string, ...unknown[]];

const managed = { managed_by: 'workshop-sync' };

const promoRow = (
  id: string,
  coupon: string | { id: string; metadata: Record<string, string> },
) => ({
  id,
  active: true,
  promotion: { type: 'coupon', coupon },
  expires_at: null,
  max_redemptions: null,
  times_redeemed: 0,
  metadata: {},
});

function recordingClient(calls: Call[]): StripeClient {
  let serial = 0;
  const record =
    (name: string, result?: unknown) =>
    (...args: unknown[]) => {
      calls.push([name, ...args]);
      serial += 1;
      return Promise.resolve(result ?? { id: `id_${String(serial)}` });
    };
  const stub = {
    products: {
      create: record('products.create'),
      update: record('products.update'),
    },
    prices: {
      create: record('prices.create'),
      update: record('prices.update'),
    },
    paymentLinks: {
      create: record('paymentLinks.create'),
      update: record('paymentLinks.update'),
    },
    promotionCodes: {
      create: record('promotionCodes.create', {
        id: 'promo_1',
        code: 'FAKE-NOT-A-REAL-CODE',
      }),
      update: record('promotionCodes.update'),
      list: (...args: unknown[]) => {
        calls.push(['promotionCodes.list', ...args]);
        return {
          autoPagingToArray: () =>
            Promise.resolve([
              promoRow('promo_ours', { id: 'c1', metadata: managed }),
              promoRow('promo_dash', { id: 'c2', metadata: {} }),
              promoRow('promo_bare', 'c3'),
            ]),
        };
      },
    },
    coupons: {
      create: record('coupons.create'),
      retrieve: record('coupons.retrieve', {
        id: 'test-lk-10',
        percent_off: 100,
        applies_to: { products: ['prod_1'] },
        max_redemptions: 10,
        times_redeemed: 0,
        valid: true,
        metadata: { managed_by: 'workshop-sync', workshop: 'lk' },
      }),
    },
  };
  return stub as unknown as StripeClient;
}

function setup() {
  const calls: Call[] = [];
  return { calls, gateway: createRealGateway(key, recordingClient(calls)) };
}

describe('the request bodies the real gateway sends', () => {
  it('creates the test coupon free, once, for one product, capped, with its own id and the managed marker', async () => {
    const { calls, gateway } = setup();
    const created = await gateway.createCoupon({
      id: 'test-lk-10',
      productId: 'prod_1',
      maxRedemptions: 10,
      workshop: 'lk',
    });
    expect(calls).toEqual([
      [
        'coupons.create',
        {
          id: 'test-lk-10',
          percent_off: 100,
          duration: 'once',
          applies_to: { products: ['prod_1'] },
          max_redemptions: 10,
          metadata: { managed_by: 'workshop-sync', workshop: 'lk' },
        },
      ],
    ]);
    expect(created).toEqual({ id: 'id_1' });
  });

  it('creates the promotion code with the coupon, the cap and the expiry, and never asks for a code', async () => {
    const { calls, gateway } = setup();
    const created = await gateway.createPromoCode({
      couponId: 'test-lk-10',
      maxRedemptions: 10,
      expiresAt: 1_800_000_000,
      workshop: 'lk',
    });
    expect(calls).toHaveLength(1);
    const body = calls[0]?.[1] as Record<string, unknown>;
    expect(calls[0]?.[0]).toBe('promotionCodes.create');
    expect(body).toEqual({
      promotion: { type: 'coupon', coupon: 'test-lk-10' },
      max_redemptions: 10,
      expires_at: 1_800_000_000,
      metadata: { workshop: 'lk' },
    });
    expect(body).not.toHaveProperty('code');
    expect(JSON.stringify(body)).not.toContain('FAKE-NOT-A-REAL-CODE');
    expect(created).toEqual({ id: 'promo_1' });
    expect(JSON.stringify(created)).not.toContain('FAKE-NOT-A-REAL-CODE');
  });

  it('expands the coupon when it lists promotion codes, and flags only a coupon our sync made', async () => {
    const { calls, gateway } = setup();
    const active = await gateway.listActivePromoCodes();
    const ofCoupon = await gateway.listPromoCodes({ coupon: 'c1' });
    expect(calls).toEqual([
      [
        'promotionCodes.list',
        { active: true, limit: 100, expand: ['data.promotion.coupon'] },
      ],
      [
        'promotionCodes.list',
        { coupon: 'c1', limit: 100, expand: ['data.promotion.coupon'] },
      ],
    ]);
    expect(active.map((p) => [p.id, p.couponId, p.couponManaged])).toEqual([
      ['promo_ours', 'c1', true],
      ['promo_dash', 'c2', false],
      ['promo_bare', 'c3', false],
    ]);
    expect(ofCoupon).toEqual(active);
  });

  it('asks Stripe to expand applies_to when it reads a coupon, because Stripe leaves it out otherwise', async () => {
    const { calls, gateway } = setup();
    const coupon = await gateway.getCoupon('test-lk-10');
    expect(calls).toEqual([
      ['coupons.retrieve', 'test-lk-10', { expand: ['applies_to'] }],
    ]);
    expect(coupon?.appliesToProducts).toEqual(['prod_1']);
  });

  it('creates a link with one fixed item, the limit, a redirect, the promotion box off and tax off', async () => {
    const { calls, gateway } = setup();
    await gateway.createLink({
      priceId: 'price_1',
      limit: 50,
      redirectUrl:
        'https://site.example/thanks/?session_id={CHECKOUT_SESSION_ID}',
      inactiveMessage: 'Sold out',
      allowPromotionCodes: false,
      automaticTax: false,
      termsRequired: true,
      ...checkoutCollection('lk'),
      paymentMethodTypes: ['card', 'cashapp'],
      metadata: { workshop: 'lk' },
    });
    expect(calls).toEqual([
      [
        'paymentLinks.create',
        {
          line_items: [{ price: 'price_1', quantity: 1 }],
          restrictions: { completed_sessions: { limit: 50 } },
          after_completion: {
            type: 'redirect',
            redirect: {
              url: 'https://site.example/thanks/?session_id={CHECKOUT_SESSION_ID}',
            },
          },
          inactive_message: 'Sold out',
          allow_promotion_codes: false,
          automatic_tax: { enabled: false },
          consent_collection: { terms_of_service: 'required' },
          payment_method_types: ['card', 'cashapp'],
          metadata: { workshop: 'lk' },
          name_collection: { individual: { enabled: true, optional: false } },
          customer_creation: 'always',
          payment_intent_data: { metadata: { workshop: 'lk' } },
          custom_fields: [
            {
              key: 'instagram',
              label: { type: 'custom', custom: 'Instagram handle' },
              type: 'text',
              optional: true,
            },
          ],
        },
      ],
    ]);
  });

  it('sends terms_of_service none when the file does not ask for the waiver', async () => {
    const { calls, gateway } = setup();
    await gateway.createLink({
      priceId: 'price_1',
      limit: 50,
      redirectUrl: 'https://site.example/t',
      inactiveMessage: 'Sold out',
      allowPromotionCodes: false,
      automaticTax: false,
      termsRequired: false,
      ...checkoutCollection('lk'),
      paymentMethodTypes: ['card', 'cashapp'],
      metadata: {},
    });
    expect(calls[0]?.[1]).toMatchObject({
      consent_collection: { terms_of_service: 'none' },
    });
  });

  it('updates a link with only the fields that changed', async () => {
    const { calls, gateway } = setup();
    await gateway.updateLink('plink_1', { limit: 40 });
    await gateway.updateLink('plink_1', { active: false });
    expect(calls).toEqual([
      [
        'paymentLinks.update',
        'plink_1',
        { restrictions: { completed_sessions: { limit: 40 } } },
      ],
      ['paymentLinks.update', 'plink_1', { active: false }],
    ]);
  });

  it('sends the payment methods on an update, and only when they changed', async () => {
    const { calls, gateway } = setup();
    await gateway.updateLink('plink_1', {
      paymentMethodTypes: ['card', 'cashapp'],
    });
    expect(calls).toEqual([
      [
        'paymentLinks.update',
        'plink_1',
        { payment_method_types: ['card', 'cashapp'] },
      ],
    ]);
  });

  it('fixes a line item by switching adjustable quantity off, never on', async () => {
    const { calls, gateway } = setup();
    await gateway.updateLink('plink_1', { fixLineItem: 'li_1' });
    expect(calls).toEqual([
      [
        'paymentLinks.update',
        'plink_1',
        {
          line_items: [
            {
              id: 'li_1',
              quantity: 1,
              adjustable_quantity: { enabled: false },
            },
          ],
        },
      ],
    ]);
  });

  it('creates a price with its lookup key and the transfer flag', async () => {
    const { calls, gateway } = setup();
    await gateway.createPrice({
      productId: 'prod',
      amount: 6500,
      currency: 'usd',
      lookupKey: 'lk',
      transferLookupKey: true,
    });
    expect(calls).toEqual([
      [
        'prices.create',
        {
          product: 'prod',
          unit_amount: 6500,
          currency: 'usd',
          lookup_key: 'lk',
          transfer_lookup_key: true,
        },
      ],
    ]);
  });

  it('sends the early link and the standard link as two separate creates, each on its own price', async () => {
    const { calls, gateway } = setup();
    const nothing: Observed = {
      product: undefined,
      activePrices: [],
      keyHolders: [],
      links: [],
      coupon: undefined,
      promos: [],
    };
    await apply(gateway, plan(desired, nothing));
    expect(calls.map((c) => c[0])).toEqual([
      'products.create',
      'prices.create',
      'prices.create',
      'paymentLinks.create',
      'paymentLinks.create',
    ]);
    const bodies = calls.map((c) => c[1] as Record<string, unknown>);
    expect(bodies[1]).toMatchObject({
      unit_amount: 5000,
      lookup_key: 'beginner-heels-2027-01-23-early',
    });
    expect(bodies[2]).toMatchObject({
      unit_amount: 6500,
      lookup_key: 'beginner-heels-2027-01-23',
    });
    expect(bodies[3]).toMatchObject({
      line_items: [{ price: 'id_2', quantity: 1 }],
      restrictions: { completed_sessions: { limit: 49 } },
      allow_promotion_codes: false,
      inactive_message:
        'This early-bird link is closed. See the workshop page for the current price and places.',
      metadata: {
        workshop: 'beginner-heels-2027-01-23',
        tier: 'early',
      },
    });
    expect(bodies[4]).toMatchObject({
      line_items: [{ price: 'id_3', quantity: 1 }],
      restrictions: { completed_sessions: { limit: 1 } },
      allow_promotion_codes: false,
      metadata: {
        workshop: 'beginner-heels-2027-01-23',
        tier: 'standard',
      },
    });
  });

  it('turns off the early link and its price after the cut-off with active=false only', async () => {
    const { calls, gateway } = setup();
    const earlyPrice = {
      id: 'price_e',
      productId: 'workshop-beginner-heels-workshop',
      amount: 5000,
      currency: 'usd',
      lookupKey: 'beginner-heels-2027-01-23-early',
      active: true,
    };
    const standardPrice = {
      ...earlyPrice,
      id: 'price_s',
      amount: 6500,
      lookupKey: 'beginner-heels-2027-01-23',
    };
    const link = (tier: 'early' | 'standard', limit: number) => ({
      id: `plink_${tier}`,
      active: true,
      url: 'https://buy.stripe.com/x',
      created: 1,
      priceId: tier === 'early' ? 'price_e' : 'price_s',
      lineItemId: 'li',
      quantity: 1,
      adjustableQuantityEnabled: false,
      limit,
      count: 0,
      redirectUrl: desiredAfter.tiers[0]?.link.redirectUrl ?? null,
      inactiveMessage:
        tier === 'early'
          ? 'This early-bird link is closed. See the workshop page for the current price and places.'
          : 'Sorry, Beginner Heels Workshop is sold out.',
      allowPromotionCodes: false,
      automaticTax: false,
      termsRequired: true,
      ...checkoutCollection('beginner-heels-2027-01-23'),
      paymentMethodTypes: ['card', 'cashapp'],
      metadata: { workshop: 'beginner-heels-2027-01-23', tier },
    });
    const observed: Observed = {
      product: {
        id: 'workshop-beginner-heels-workshop',
        name: 'Beginner Heels Workshop',
        active: true,
      },
      activePrices: [earlyPrice, standardPrice],
      keyHolders: [earlyPrice, standardPrice],
      links: [link('early', 49), link('standard', 1)],
      coupon: undefined,
      promos: [],
    };
    await apply(gateway, plan(desiredAfter, observed));
    expect(calls).toEqual([
      [
        'paymentLinks.update',
        'plink_early',
        { active: false, metadata: { early_ended: '1798790399' } },
      ],
      [
        'paymentLinks.update',
        'plink_standard',
        { restrictions: { completed_sessions: { limit: 50 } } },
      ],
      ['prices.update', 'price_e', { active: false }],
    ]);
  });

  it('deactivates a code and archives a price with active=false only', async () => {
    const { calls, gateway } = setup();
    await gateway.setPromoCodeActive('promo_1', false);
    await gateway.setPriceActive('price_1', false);
    expect(calls).toEqual([
      ['promotionCodes.update', 'promo_1', { active: false }],
      ['prices.update', 'price_1', { active: false }],
    ]);
  });

  it.each([
    ['required', true],
    ['none', false],
    [undefined, false],
  ])(
    'reads consent_collection terms_of_service %s as %s',
    async (terms, expected) => {
      const link = {
        id: 'plink_1',
        active: true,
        url: 'https://buy.stripe.com/x',
        line_items: {
          data: [{ id: 'li_1', price: { id: 'price_1' }, quantity: 1 }],
        },
        restrictions: null,
        after_completion: { type: 'hosted_confirmation' },
        inactive_message: null,
        allow_promotion_codes: false,
        automatic_tax: { enabled: false },
        name_collection: null,
        customer_creation: 'if_required',
        payment_intent_data: null,
        custom_fields: [],
        consent_collection:
          terms === undefined ? null : { terms_of_service: terms },
        metadata: {},
      };
      const client = {
        paymentLinks: {
          list: () => ({ autoPagingToArray: () => Promise.resolve([link]) }),
        },
      } as unknown as StripeClient;
      const links = await createRealGateway(key, client).listLinks();
      expect(links.map((l) => l.termsRequired)).toEqual([expected]);
    },
  );

  it.each([
    [
      ['card', 'cashapp'],
      ['card', 'cashapp'],
    ],
    [null, null],
  ])('reads payment_method_types %j back as %j', async (sent, expected) => {
    const link = {
      id: 'plink_1',
      active: true,
      url: 'https://buy.stripe.com/x',
      line_items: {
        data: [{ id: 'li_1', price: { id: 'price_1' }, quantity: 1 }],
      },
      restrictions: null,
      after_completion: { type: 'hosted_confirmation' },
      inactive_message: null,
      allow_promotion_codes: false,
      automatic_tax: { enabled: false },
      consent_collection: null,
      name_collection: null,
      customer_creation: 'if_required',
      payment_intent_data: null,
      custom_fields: [],
      payment_method_types: sent,
      metadata: {},
    };
    const client = {
      paymentLinks: {
        list: () => ({ autoPagingToArray: () => Promise.resolve([link]) }),
      },
    } as unknown as StripeClient;
    const links = await createRealGateway(key, client).listLinks();
    expect(links.map((l) => l.paymentMethodTypes)).toEqual([expected]);
  });

  it('counts every write and no read', async () => {
    const { gateway } = setup();
    await gateway.createProduct({ id: 'p', name: 'n' });
    await gateway.setPromoCodeActive('promo_1', false);
    expect(gateway.writeCalls).toBe(2);
  });

  it('reactivates a product with its name', async () => {
    const { calls, gateway } = setup();
    await gateway.updateProduct('p1', { name: 'N', active: true });
    expect(calls).toEqual([
      ['products.update', 'p1', { name: 'N', active: true }],
    ]);
    expect(gateway.writeCalls).toBe(1);
  });

  it('writes the generation stamp to the product metadata, only when there is one', async () => {
    const { calls, gateway } = setup();
    await gateway.createProduct({ id: 'p', name: 'n', generation: 'g1' });
    await gateway.updateProduct('p', {
      name: 'n',
      active: true,
      generation: 'g2',
    });
    expect(calls).toEqual([
      [
        'products.create',
        { id: 'p', name: 'n', metadata: { generation: 'g1' } },
      ],
      [
        'products.update',
        'p',
        { name: 'n', active: true, metadata: { generation: 'g2' } },
      ],
    ]);
  });
});
