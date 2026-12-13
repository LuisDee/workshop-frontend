import { describe, expect, it } from 'vitest';
import { createRealGateway, type StripeClient } from '../../src/stripe/real';

const key = ['rk', 'test', 'BODYBODYBODY1234567890'].join('_');

type Call = [string, ...unknown[]];

function recordingClient(calls: Call[]): StripeClient {
  const record =
    (name: string, result: unknown = { id: 'x' }) =>
    (...args: unknown[]) => {
      calls.push([name, ...args]);
      return Promise.resolve(result);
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
    coupons: {
      create: record('coupons.create'),
      del: record('coupons.del'),
    },
    promotionCodes: {
      create: record('promotionCodes.create'),
      update: record('promotionCodes.update'),
    },
  };
  return stub as unknown as StripeClient;
}

function setup() {
  const calls: Call[] = [];
  return { calls, gateway: createRealGateway(key, recordingClient(calls)) };
}

describe('the request bodies the real gateway sends', () => {
  it('creates a link with one fixed item, the limit, a redirect, the promotion switch and tax off', async () => {
    const { calls, gateway } = setup();
    await gateway.createLink({
      priceId: 'price_1',
      limit: 50,
      redirectUrl:
        'https://site.example/thanks/?session_id={CHECKOUT_SESSION_ID}',
      inactiveMessage: 'Sold out',
      allowPromotionCodes: true,
      automaticTax: false,
      termsRequired: true,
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
          allow_promotion_codes: true,
          automatic_tax: { enabled: false },
          consent_collection: { terms_of_service: 'required' },
          payment_method_types: ['card', 'cashapp'],
          metadata: { workshop: 'lk' },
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

  it('creates a coupon that is a fixed amount, used once, with its deadline', async () => {
    const { calls, gateway } = setup();
    await gateway.createCoupon({
      id: 'c1',
      amountOff: 1500,
      currency: 'usd',
      redeemBy: 1798790399,
    });
    expect(calls).toEqual([
      [
        'coupons.create',
        {
          id: 'c1',
          amount_off: 1500,
          currency: 'usd',
          redeem_by: 1798790399,
          duration: 'once',
        },
      ],
    ]);
  });

  it('creates a promotion code with the deadline and no first-time restriction', async () => {
    const { calls, gateway } = setup();
    await gateway.createPromoCode({
      code: 'EARLY1',
      couponId: 'c1',
      expiresAt: 1798790399,
      workshop: 'lk',
    });
    expect(calls).toEqual([
      [
        'promotionCodes.create',
        {
          promotion: { type: 'coupon', coupon: 'c1' },
          code: 'EARLY1',
          expires_at: 1798790399,
          metadata: { workshop: 'lk' },
        },
      ],
    ]);
  });

  it('deactivates a code and archives a price with active=false only', async () => {
    const { calls, gateway } = setup();
    await gateway.deactivatePromoCode('promo_1');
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
    await gateway.deactivatePromoCode('promo_1');
    expect(gateway.writeCalls).toBe(2);
  });

  it('deletes a coupon by id and reactivates a product with its name', async () => {
    const { calls, gateway } = setup();
    await gateway.deleteCoupon('c1');
    await gateway.updateProduct('p1', { name: 'N', active: true });
    expect(calls).toEqual([
      ['coupons.del', 'c1'],
      ['products.update', 'p1', { name: 'N', active: true }],
    ]);
    expect(gateway.writeCalls).toBe(2);
  });
});
