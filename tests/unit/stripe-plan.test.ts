import { describe, expect, it } from 'vitest';
import { apply, observe } from '../../src/stripe/apply';
import { buyUrl, desiredFrom } from '../../src/stripe/desired';
import { FakeStripe } from '../../src/stripe/fake';
import type {
  Observed,
  ObservedLink,
  ObservedPrice,
  ObservedPromo,
} from '../../src/stripe/model';
import { plan } from '../../src/stripe/plan';
import {
  renderAction,
  renderBuyLink,
  renderPlan,
} from '../../src/stripe/render';
import {
  desired,
  SITE,
  withoutEarlyBird,
  workshopWith,
} from './stripe-support';

const KEY = 'beginner-heels-2027-01-23';
const PRODUCT = 'workshop-beginner-heels-workshop';
const COUPON = `${KEY}-early-1500-1798790399`;

const nothing: Observed = {
  product: undefined,
  activePrices: [],
  priceHoldingKey: undefined,
  links: [],
  coupon: undefined,
  promos: [],
};

const price = (over: Partial<ObservedPrice> = {}): ObservedPrice => ({
  id: 'price_a',
  productId: PRODUCT,
  amount: 6500,
  currency: 'usd',
  lookupKey: KEY,
  active: true,
  ...over,
});

const link = (over: Partial<ObservedLink> = {}): ObservedLink => ({
  id: 'plink_a',
  active: true,
  url: 'https://buy.stripe.com/x',
  created: 100,
  priceId: 'price_a',
  lineItemId: 'li_a',
  quantity: 1,
  adjustableQuantityEnabled: false,
  limit: 50,
  count: 0,
  redirectUrl: desired.link.redirectUrl,
  inactiveMessage: desired.link.inactiveMessage,
  allowPromotionCodes: true,
  automaticTax: false,
  termsRequired: true,
  paymentMethodTypes: ['card', 'cashapp'],
  metadata: { workshop: KEY },
  ...over,
});

const promo = (over: Partial<ObservedPromo> = {}): ObservedPromo => ({
  id: 'promo_a',
  code: 'EARLY20270123',
  active: true,
  couponId: COUPON,
  expiresAt: 1798790399,
  workshop: KEY,
  ...over,
});

const settled: Observed = {
  product: { id: PRODUCT, name: 'Beginner Heels Workshop', active: true },
  activePrices: [price()],
  priceHoldingKey: price(),
  links: [link()],
  coupon: {
    id: COUPON,
    amountOff: 1500,
    currency: 'usd',
    redeemBy: 1798790399,
  },
  promos: [promo()],
};

const settledWith = (over: Partial<Observed>): Observed => ({
  ...settled,
  ...over,
});

describe('renderAction', () => {
  it('shows every kind of action as the line a person reads', () => {
    expect(
      renderAction({ kind: 'createProduct', id: 'workshop-x', name: 'X Day' }),
    ).toBe('+ product  workshop-x  "X Day"');
    expect(
      renderAction({
        kind: 'updateProduct',
        id: 'workshop-x',
        from: 'Old',
        name: 'New',
      }),
    ).toBe('~ product  workshop-x  name "Old" -> "New"');
    expect(
      renderAction({
        kind: 'createPrice',
        productId: 'p',
        amount: 6500,
        currency: 'usd',
        lookupKey: 'k1',
        transferLookupKey: false,
      }),
    ).toBe('+ price  USD 65.00  lookup_key=k1');
    expect(
      renderAction({
        kind: 'createPrice',
        productId: 'p',
        amount: 7000,
        currency: 'usd',
        lookupKey: 'k1',
        transferLookupKey: true,
      }),
    ).toBe(
      '+ price  USD 70.00  lookup_key=k1  (moves the key from the old price)',
    );
    expect(
      renderAction({
        kind: 'deactivatePrice',
        price: price({ id: 'price_old', amount: 5000 }),
      }),
    ).toBe('- price  price_old  USD 50.00  deactivate');
    expect(
      renderAction({
        kind: 'deactivatePrice',
        price: price({ id: 'price_old', amount: null }),
      }),
    ).toBe('- price  price_old  USD 0.00  deactivate');
    expect(
      renderAction({
        kind: 'createCoupon',
        id: 'c1',
        amountOff: 1500,
        currency: 'usd',
        redeemBy: 1798790399,
      }),
    ).toBe('+ coupon  c1  USD 15.00 off  redeem_by=1798790399');
    expect(
      renderAction({
        kind: 'deactivatePromo',
        promo: promo({ id: 'promo_9' }),
      }),
    ).toBe('- promo code  EARLY20270123  promo_9  deactivate');
    expect(
      renderAction({
        kind: 'createPromo',
        code: 'EARLY1',
        couponId: 'c1',
        expiresAt: 1798790399,
        workshop: KEY,
      }),
    ).toBe('+ promo code  EARLY1  coupon=c1  expires_at=1798790399');
    expect(
      renderAction({
        kind: 'deactivateLink',
        link: link({ id: 'plink_old' }),
      }),
    ).toBe('- link  plink_old  deactivate');
  });

  it('mentions sold places only when some were carried over', () => {
    const settings = {
      redirectUrl: 'https://r.example/t',
      inactiveMessage: 'm',
      allowPromotionCodes: true,
      automaticTax: false as const,
      termsRequired: true,
      paymentMethodTypes: ['card', 'cashapp'],
      metadata: {},
    };
    expect(
      renderAction({
        kind: 'createLink',
        priceId: null,
        limit: 50,
        carried: 0,
        settings,
      }),
    ).toBe(
      '+ link  limit=50  waiver=required  payment_methods=card,cashapp  redirect=https://r.example/t',
    );
    expect(
      renderAction({
        kind: 'createLink',
        priceId: null,
        limit: 47,
        carried: 3,
        settings,
      }),
    ).toBe(
      '+ link  limit=47  (3 already sold on the old link)  waiver=required  payment_methods=card,cashapp  redirect=https://r.example/t',
    );
  });

  it('lists every changed link setting, and spells out the line item fix', () => {
    expect(
      renderAction({
        kind: 'updateLink',
        id: 'plink_a',
        changes: { limit: 49, allowPromotionCodes: false },
      }),
    ).toBe('~ link  plink_a  limit=49 allowPromotionCodes=false');
    expect(
      renderAction({
        kind: 'updateLink',
        id: 'plink_a',
        changes: {
          redirectUrl: 'https://r.example',
          inactiveMessage: 'gone',
          metadata: { workshop: KEY },
          automaticTax: false,
          fixLineItem: 'li_a',
        },
      }),
    ).toBe(
      '~ link  plink_a  redirectUrl="https://r.example" inactiveMessage="gone" metadata={"workshop":"beginner-heels-2027-01-23"} automaticTax=false line item quantity=1 adjustable_quantity=off',
    );
  });
});

describe('renderPlan and renderBuyLink', () => {
  it('says there is nothing to do, or lists one line per action in order', () => {
    expect(renderPlan([])).toEqual(['no changes']);
    expect(
      renderPlan([
        { kind: 'createProduct', id: 'a', name: 'A' },
        { kind: 'deactivateLink', link: link({ id: 'plink_z' }) },
      ]),
    ).toEqual(['+ product  a  "A"', '- link  plink_z  deactivate']);
  });

  it('prints the buy link with the early bird code, or without it', () => {
    expect(renderBuyLink(desired, undefined)).toBe('buy link: not created yet');
    expect(renderBuyLink(desired, 'https://buy.stripe.com/abc')).toBe(
      'buy link: https://buy.stripe.com/abc?prefilled_promo_code=EARLY20270123',
    );
    expect(renderBuyLink(withoutEarlyBird, 'https://buy.stripe.com/abc')).toBe(
      'buy link: https://buy.stripe.com/abc',
    );
  });
});

describe('desiredFrom', () => {
  it('derives every Stripe value from the workshop file', () => {
    expect(desired).toEqual({
      product: { id: PRODUCT, name: 'Beginner Heels Workshop' },
      price: { amount: 6500, currency: 'usd', lookupKey: KEY },
      link: {
        limit: 50,
        redirectUrl:
          'https://workshop.example/thanks/?session_id={CHECKOUT_SESSION_ID}',
        inactiveMessage: 'Sorry, Beginner Heels Workshop is sold out.',
        allowPromotionCodes: true,
        automaticTax: false,
        termsRequired: true,
        paymentMethodTypes: ['card', 'cashapp'],
        metadata: { workshop: KEY },
      },
      earlyBird: {
        couponId: COUPON,
        amountOff: 1500,
        currency: 'usd',
        redeemBy: 1798790399,
        code: 'EARLY20270123',
        expiresAt: 1798790399,
      },
    });
  });

  it('has no early bird and no promotion codes without one, and trims trailing slashes', () => {
    const plain = desiredFrom(
      workshopWith({ earlyBird: undefined }),
      `${SITE}//`,
    );
    expect(plain.earlyBird).toBeUndefined();
    expect(plain.link.allowPromotionCodes).toBe(false);
    expect(plain.link.redirectUrl).toBe(
      'https://workshop.example/thanks/?session_id={CHECKOUT_SESSION_ID}',
    );
  });

  it('builds a buy url that keeps existing query parameters', () => {
    expect(buyUrl('https://b.example/x', undefined)).toBe(
      'https://b.example/x',
    );
    expect(buyUrl('https://b.example/x?a=1', 'E1')).toBe(
      'https://b.example/x?a=1&prefilled_promo_code=E1',
    );
  });
});

describe('plan on an empty account', () => {
  it('creates everything in the order Stripe needs it', () => {
    expect(plan(desired, nothing)).toEqual([
      { kind: 'createProduct', id: PRODUCT, name: 'Beginner Heels Workshop' },
      {
        kind: 'createPrice',
        productId: PRODUCT,
        amount: 6500,
        currency: 'usd',
        lookupKey: KEY,
        transferLookupKey: false,
      },
      {
        kind: 'createCoupon',
        id: COUPON,
        amountOff: 1500,
        currency: 'usd',
        redeemBy: 1798790399,
      },
      {
        kind: 'createPromo',
        code: 'EARLY20270123',
        couponId: COUPON,
        expiresAt: 1798790399,
        workshop: KEY,
      },
      {
        kind: 'createLink',
        priceId: null,
        limit: 50,
        carried: 0,
        settings: {
          redirectUrl: desired.link.redirectUrl,
          inactiveMessage: desired.link.inactiveMessage,
          allowPromotionCodes: true,
          automaticTax: false,
          termsRequired: true,
          paymentMethodTypes: ['card', 'cashapp'],
          metadata: { workshop: KEY },
        },
      },
    ]);
  });

  it('skips the coupon and promotion code when the file has no early bird', () => {
    expect(plan(withoutEarlyBird, nothing).map((a) => a.kind)).toEqual([
      'createProduct',
      'createPrice',
      'createLink',
    ]);
  });
});

describe('plan on a settled account', () => {
  it('has nothing to do', () => {
    expect(plan(desired, settled)).toEqual([]);
  });

  it('renames a product', () => {
    expect(
      plan(
        desired,
        settledWith({ product: { id: PRODUCT, name: 'Old', active: true } }),
      ),
    ).toEqual([
      {
        kind: 'updateProduct',
        id: PRODUCT,
        from: 'Old',
        name: 'Beginner Heels Workshop',
      },
    ]);
  });

  it('does not recreate a coupon that exists', () => {
    expect(
      plan(desired, settledWith({ coupon: undefined })).map((a) => a.kind),
    ).toEqual(['createCoupon']);
  });
});

describe('plan on prices', () => {
  const differing: [string, Partial<ObservedPrice>][] = [
    ['amount', { amount: 6400 }],
    ['currency', { currency: 'eur' }],
    ['lookup key', { lookupKey: 'other' }],
  ];

  it.each(differing)(
    'a price with another %s is replaced and then deactivated',
    (_name, over) => {
      const stale = price({ id: 'price_old', ...over });
      expect(
        plan(
          desired,
          settledWith({
            activePrices: [stale],
            priceHoldingKey: undefined,
            links: [],
          }),
        ).filter((a) => a.kind.endsWith('Price')),
      ).toEqual([
        {
          kind: 'createPrice',
          productId: PRODUCT,
          amount: 6500,
          currency: 'usd',
          lookupKey: KEY,
          transferLookupKey: false,
        },
        { kind: 'deactivatePrice', price: stale },
      ]);
    },
  );

  it('moves the lookup key when another price holds it', () => {
    const holder = price({ id: 'price_old', amount: 5000 });
    expect(
      plan(
        desired,
        settledWith({
          activePrices: [holder],
          priceHoldingKey: holder,
          links: [],
        }),
      ).find((a) => a.kind === 'createPrice'),
    ).toMatchObject({ transferLookupKey: true });
  });

  it('keeps the matching price and deactivates every other active one, in order', () => {
    const s1 = price({ id: 'price_s1', amount: 1 });
    const s2 = price({ id: 'price_s2', amount: 2, lookupKey: null });
    expect(
      plan(desired, settledWith({ activePrices: [s1, price(), s2] })),
    ).toEqual([
      { kind: 'deactivatePrice', price: s1 },
      { kind: 'deactivatePrice', price: s2 },
    ]);
  });
});

describe('plan on promotion codes', () => {
  it('deactivates every promotion code when the file has no early bird', () => {
    const other = promo({ id: 'promo_b', code: 'SPRING' });
    expect(
      plan(withoutEarlyBird, settledWith({ promos: [promo(), other] })).filter(
        (a) => a.kind !== 'updateLink',
      ),
    ).toEqual([
      { kind: 'deactivatePromo', promo: promo() },
      { kind: 'deactivatePromo', promo: other },
    ]);
  });

  it('accepts the code in any letter case', () => {
    expect(
      plan(
        desired,
        settledWith({ promos: [promo({ code: 'early20270123' })] }),
      ),
    ).toEqual([]);
  });

  const wrong: [string, Partial<ObservedPromo>][] = [
    ['coupon', { couponId: 'other' }],
    ['expiry', { expiresAt: 1 }],
    ['code', { code: 'LATE' }],
  ];

  it.each(wrong)(
    'replaces a promotion code with the wrong %s',
    (_name, over) => {
      const bad = promo({ id: 'promo_bad', ...over });
      expect(plan(desired, settledWith({ promos: [bad] }))).toEqual([
        { kind: 'deactivatePromo', promo: bad },
        {
          kind: 'createPromo',
          code: 'EARLY20270123',
          couponId: COUPON,
          expiresAt: 1798790399,
          workshop: KEY,
        },
      ]);
    },
  );

  it('keeps one matching code and deactivates a duplicate', () => {
    const copy = promo({ id: 'promo_copy' });
    expect(plan(desired, settledWith({ promos: [promo(), copy] }))).toEqual([
      { kind: 'deactivatePromo', promo: copy },
    ]);
  });
});

describe('plan on links', () => {
  it('ignores links that belong to another workshop', () => {
    const foreign = link({ id: 'plink_f', metadata: { workshop: 'other' } });
    const bare = link({ id: 'plink_g', metadata: {} });
    expect(
      plan(desired, settledWith({ links: [foreign, bare, link()] })),
    ).toEqual([]);
  });

  const drifts: [string, Partial<ObservedLink>, object][] = [
    ['limit', { limit: 49 }, { limit: 50 }],
    ['unlimited', { limit: null }, { limit: 50 }],
    [
      'redirect',
      { redirectUrl: null },
      { redirectUrl: desired.link.redirectUrl },
    ],
    [
      'inactive message',
      { inactiveMessage: 'x' },
      { inactiveMessage: desired.link.inactiveMessage },
    ],
    [
      'promotion codes',
      { allowPromotionCodes: false },
      { allowPromotionCodes: true },
    ],
    ['automatic tax', { automaticTax: true }, { automaticTax: false }],
    ['quantity', { quantity: 2 }, { fixLineItem: 'li_a' }],
    [
      'adjustable quantity',
      { adjustableQuantityEnabled: true },
      { fixLineItem: 'li_a' },
    ],
  ];

  it.each(drifts)(
    'puts back a drifted %s and nothing else',
    (_n, over, changes) => {
      expect(plan(desired, settledWith({ links: [link(over)] }))).toEqual([
        { kind: 'updateLink', id: 'plink_a', changes },
      ]);
    },
  );

  it('puts back several drifted settings in one update', () => {
    expect(
      plan(
        desired,
        settledWith({
          links: [link({ limit: 1, quantity: 3, automaticTax: true })],
        }),
      ),
    ).toEqual([
      {
        kind: 'updateLink',
        id: 'plink_a',
        changes: { limit: 50, automaticTax: false, fixLineItem: 'li_a' },
      },
    ]);
  });

  it('counts sales carried from an earlier link against the limit', () => {
    expect(
      plan(
        desired,
        settledWith({
          links: [
            link({
              limit: 47,
              metadata: { workshop: KEY, carried_sales: '3' },
            }),
          ],
        }),
      ),
    ).toEqual([]);
    expect(
      plan(
        desired,
        settledWith({
          links: [
            link({
              limit: 50,
              metadata: { workshop: KEY, carried_sales: '3' },
            }),
          ],
        }),
      ),
    ).toEqual([{ kind: 'updateLink', id: 'plink_a', changes: { limit: 47 } }]);
  });

  it.each(['abc', '-2', '1.5', '0', ''])(
    'treats carried sales of "%s" as none',
    (value) => {
      expect(
        plan(
          desired,
          settledWith({
            links: [
              link({ metadata: { workshop: KEY, carried_sales: value } }),
            ],
          }),
        ),
      ).toEqual([]);
    },
  );

  it('does not read an invalid carried sales count as a discount', () => {
    expect(
      plan(
        desired,
        settledWith({
          links: [
            link({
              limit: 49,
              metadata: { workshop: KEY, carried_sales: '-1' },
            }),
          ],
        }),
      ),
    ).toEqual([{ kind: 'updateLink', id: 'plink_a', changes: { limit: 50 } }]);
  });

  it('keeps the oldest active link, breaking ties by id, and deactivates the rest in that order', () => {
    const oldest = link({ id: 'plink_b', created: 1 });
    const tieA = link({ id: 'plink_a', created: 5 });
    const tieC = link({ id: 'plink_c', created: 5 });
    const newest = link({ id: 'plink_d', created: 9 });
    expect(
      plan(desired, settledWith({ links: [newest, tieC, oldest, tieA] })),
    ).toEqual([
      { kind: 'deactivateLink', link: tieA },
      { kind: 'deactivateLink', link: tieC },
      { kind: 'deactivateLink', link: newest },
    ]);
  });

  it('keeps the older of two links created in the same second by id', () => {
    const a = link({ id: 'plink_a', created: 5 });
    const b = link({ id: 'plink_b', created: 5 });
    expect(plan(desired, settledWith({ links: [b, a] }))).toEqual([
      { kind: 'deactivateLink', link: b },
    ]);
  });

  it('leaves a sold-out link alone and makes no new one', () => {
    expect(
      plan(
        desired,
        settledWith({ links: [link({ active: false, count: 50 })] }),
      ),
    ).toEqual([]);
  });

  it('makes a link for a kept price when the old link is inactive and on another price', () => {
    const old = link({
      id: 'plink_old',
      priceId: 'price_old',
      active: false,
      count: 3,
    });
    expect(plan(desired, settledWith({ links: [old] }))).toEqual([
      {
        kind: 'createLink',
        priceId: 'price_a',
        limit: 47,
        carried: 3,
        settings: {
          redirectUrl: desired.link.redirectUrl,
          inactiveMessage: desired.link.inactiveMessage,
          allowPromotionCodes: true,
          automaticTax: false,
          termsRequired: true,
          paymentMethodTypes: ['card', 'cashapp'],
          metadata: { workshop: KEY, carried_sales: '3' },
        },
      },
    ]);
  });

  it('replaces an active link whose waiver setting differs, keeping the sold count', () => {
    const noWaiver = link({ termsRequired: false, count: 4 });
    expect(plan(desired, settledWith({ links: [noWaiver] }))).toEqual([
      { kind: 'deactivateLink', link: noWaiver },
      {
        kind: 'createLink',
        priceId: 'price_a',
        limit: 46,
        carried: 4,
        settings: {
          redirectUrl: desired.link.redirectUrl,
          inactiveMessage: desired.link.inactiveMessage,
          allowPromotionCodes: true,
          automaticTax: false,
          termsRequired: true,
          paymentMethodTypes: ['card', 'cashapp'],
          metadata: { workshop: KEY, carried_sales: '4' },
        },
      },
    ]);
  });

  it('never reopens a closed link that has the wrong waiver setting', () => {
    const closed = link({ termsRequired: false, active: false, count: 2 });
    const actions = plan(desired, settledWith({ links: [closed] }));
    expect(actions.map((a) => a.kind)).toEqual(['createLink']);
  });

  it.each([
    ['null (the account default)', null],
    ['a different set', ['card', 'cashapp', 'wechat_pay']],
    ['a subset', ['card']],
  ])(
    'updates a link whose payment methods are %s to the pinned set',
    (_n, observed) => {
      const wrong = link({ paymentMethodTypes: observed });
      expect(plan(desired, settledWith({ links: [wrong] }))).toEqual([
        {
          kind: 'updateLink',
          id: 'plink_a',
          changes: { paymentMethodTypes: ['card', 'cashapp'] },
        },
      ]);
    },
  );

  it('reopens a switched-off link and fixes its payment methods in one update', () => {
    const off = link({ active: false, paymentMethodTypes: null });
    expect(plan(desired, settledWith({ links: [off] }))).toEqual([
      {
        kind: 'updateLink',
        id: 'plink_a',
        changes: { paymentMethodTypes: ['card', 'cashapp'], active: true },
      },
    ]);
  });

  it('plans nothing when the same payment methods come back in another order', () => {
    const reordered = link({ paymentMethodTypes: ['cashapp', 'card'] });
    expect(plan(desired, settledWith({ links: [reordered] }))).toEqual([]);
  });

  it('pins the methods the file lists, sorted, and nothing else', () => {
    const cardOnly = desiredFrom(
      workshopWith({ paymentMethods: ['card'] }),
      SITE,
    );
    expect(cardOnly.link.paymentMethodTypes).toEqual(['card']);
    expect(desired.link.paymentMethodTypes).toEqual(['card', 'cashapp']);
    const flipped = desiredFrom(
      workshopWith({ paymentMethods: ['cashapp', 'card'] }),
      SITE,
    );
    expect(flipped.link.paymentMethodTypes).toEqual(['card', 'cashapp']);
    expect(plan(cardOnly, settledWith({ links: [link()] }))).toEqual([
      {
        kind: 'updateLink',
        id: 'plink_a',
        changes: { paymentMethodTypes: ['card'] },
      },
    ]);
  });

  it('prints the payment methods on a new link and on an update', () => {
    expect(
      renderAction({
        kind: 'updateLink',
        id: 'plink_a',
        changes: { paymentMethodTypes: ['card', 'cashapp'] },
      }),
    ).toBe('~ link  plink_a  paymentMethodTypes=["card","cashapp"]');
    const lines = renderPlan(plan(desired, nothing));
    expect(lines.filter((l) => l.startsWith('+ link'))).toEqual([
      expect.stringContaining('payment_methods=card,cashapp'),
    ]);
  });

  it('asks for the waiver on the new link only when the file does', () => {
    const optional = desiredFrom(workshopWith({ waiverRequired: false }), SITE);
    expect(optional.link.termsRequired).toBe(false);
    expect(desired.link.termsRequired).toBe(true);
    const actions = plan(optional, settledWith({ links: [link()] }));
    expect(actions[0]).toEqual({ kind: 'deactivateLink', link: link() });
    expect(actions[1]).toMatchObject({
      kind: 'createLink',
      settings: { termsRequired: false },
    });
    expect(actions).toHaveLength(2);
  });

  it('adds up sales across every superseded link and deactivates the active ones', () => {
    const one = link({ id: 'plink_1', priceId: 'price_old', count: 2 });
    const two = link({
      id: 'plink_2',
      priceId: 'price_old2',
      count: 4,
      active: false,
    });
    const actions = plan(
      desired,
      settledWith({
        activePrices: [],
        priceHoldingKey: undefined,
        links: [one, two],
      }),
    );
    expect(actions.find((a) => a.kind === 'createLink')).toMatchObject({
      priceId: null,
      limit: 44,
      carried: 6,
      settings: { metadata: { workshop: KEY, carried_sales: '6' } },
    });
    expect(actions.filter((a) => a.kind === 'deactivateLink')).toEqual([
      { kind: 'deactivateLink', link: one },
    ]);
    expect(actions.map((a) => a.kind).slice(-2)).toEqual([
      'deactivateLink',
      'createLink',
    ]);
  });

  it('makes no link when one place is left less than zero, and one when exactly one is left', () => {
    const sold = (count: number) =>
      plan(
        desired,
        settledWith({
          links: [link({ priceId: 'price_old', count, active: false })],
        }),
      ).filter((a) => a.kind === 'createLink');
    expect(sold(50)).toEqual([]);
    expect(sold(51)).toEqual([]);
    expect(sold(49)).toMatchObject([{ limit: 1, carried: 49 }]);
  });
});

describe('apply', () => {
  it('runs the actions in the order given and reports what each made', async () => {
    const fake = new FakeStripe();
    const actions = plan(desired, nothing);
    const done = await apply(fake, actions);
    expect(fake.calls).toEqual([
      'createProduct',
      'createPrice',
      'createCoupon',
      'createPromoCode',
      'createLink',
    ]);
    expect(done.map((d) => d.action)).toEqual(actions);
    expect(done.map((d) => d.id)).toEqual([
      PRODUCT,
      'price_1',
      COUPON,
      'promo_2',
      'plink_3',
    ]);
    expect([...fake.state.links.values()][0]?.priceId).toBe('price_1');
  });

  it('applies updates and deactivations to the right objects', async () => {
    const fake = new FakeStripe();
    fake.state.products.set(PRODUCT, {
      id: PRODUCT,
      name: 'Old',
      active: true,
    });
    fake.state.prices.set('price_a', price());
    const p = promo();
    fake.state.promos.set('promo_a', p);
    const { id: madeId } = await fake.createLink({
      priceId: 'price_a',
      limit: 50,
      redirectUrl: 'r',
      inactiveMessage: 'm',
      allowPromotionCodes: true,
      automaticTax: false,
      termsRequired: true,
      paymentMethodTypes: ['card', 'cashapp'],
      metadata: { workshop: KEY },
    });
    const made = link({ id: madeId });
    const done = await apply(fake, [
      { kind: 'updateProduct', id: PRODUCT, from: 'Old', name: 'New' },
      { kind: 'deactivatePrice', price: price() },
      { kind: 'deactivatePromo', promo: p },
      { kind: 'updateLink', id: made.id, changes: { limit: 44 } },
      { kind: 'deactivateLink', link: made },
    ]);
    expect(done.map((d) => d.id)).toEqual([
      PRODUCT,
      'price_a',
      'promo_a',
      made.id,
      made.id,
    ]);
    expect(fake.state.products.get(PRODUCT)?.name).toBe('New');
    expect(fake.state.prices.get('price_a')?.active).toBe(false);
    expect(fake.state.promos.get('promo_a')?.active).toBe(false);
    expect(fake.state.links.get(made.id)).toMatchObject({
      limit: 44,
      active: false,
    });
  });

  it('refuses a link that needs a price nobody made', async () => {
    const fake = new FakeStripe();
    await expect(
      apply(fake, [
        {
          kind: 'createLink',
          priceId: null,
          limit: 5,
          carried: 0,
          settings: desired.link,
        },
      ]),
    ).rejects.toThrow('plan error: a link needs a price that was not made');
    expect(fake.writeCalls).toBe(0);
  });

  it('sends the coupon, promotion code and link fields Stripe needs', async () => {
    const fake = new FakeStripe();
    await fake.createProduct({ id: PRODUCT, name: 'n' });
    await apply(fake, [
      {
        kind: 'createCoupon',
        id: 'c1',
        amountOff: 1500,
        currency: 'usd',
        redeemBy: 99,
      },
      {
        kind: 'createPromo',
        code: 'E1',
        couponId: 'c1',
        expiresAt: 98,
        workshop: KEY,
      },
      {
        kind: 'createPrice',
        productId: PRODUCT,
        amount: 6500,
        currency: 'usd',
        lookupKey: KEY,
        transferLookupKey: false,
      },
      {
        kind: 'createLink',
        priceId: null,
        limit: 7,
        carried: 0,
        settings: desired.link,
      },
    ]);
    expect(fake.state.coupons.get('c1')).toEqual({
      id: 'c1',
      amountOff: 1500,
      currency: 'usd',
      redeemBy: 99,
    });
    expect([...fake.state.promos.values()][0]).toMatchObject({
      code: 'E1',
      couponId: 'c1',
      expiresAt: 98,
      workshop: KEY,
    });
    expect([...fake.state.prices.values()][0]).toMatchObject({
      productId: PRODUCT,
      amount: 6500,
      currency: 'usd',
      lookupKey: KEY,
    });
    expect([...fake.state.links.values()][0]).toMatchObject({
      limit: 7,
      redirectUrl: desired.link.redirectUrl,
      inactiveMessage: desired.link.inactiveMessage,
      allowPromotionCodes: true,
      automaticTax: false,
      metadata: { workshop: KEY },
    });
  });

  it('moves the lookup key when the price action says so', async () => {
    const fake = new FakeStripe();
    await fake.createProduct({ id: PRODUCT, name: 'n' });
    await fake.createPrice({
      productId: PRODUCT,
      amount: 1,
      currency: 'usd',
      lookupKey: KEY,
      transferLookupKey: false,
    });
    await apply(fake, [
      {
        kind: 'createPrice',
        productId: PRODUCT,
        amount: 2,
        currency: 'usd',
        lookupKey: KEY,
        transferLookupKey: true,
      },
    ]);
    expect(fake.state.prices.get('price_1')?.lookupKey).toBeNull();
  });
});

describe('observe', () => {
  it('reads only what belongs to this workshop', async () => {
    const fake = new FakeStripe();
    fake.state.products.set(PRODUCT, {
      id: PRODUCT,
      name: 'Beginner Heels Workshop',
      active: true,
    });
    fake.state.prices.set('price_a', price());
    fake.state.prices.set(
      'price_off',
      price({ id: 'price_off', active: false }),
    );
    fake.state.prices.set(
      'price_other',
      price({ id: 'price_other', productId: 'x' }),
    );
    fake.state.links.set('plink_a', link());
    fake.state.links.set(
      'plink_f',
      link({ id: 'plink_f', metadata: { workshop: 'other' } }),
    );
    fake.state.coupons.set(COUPON, {
      id: COUPON,
      amountOff: 1500,
      currency: 'usd',
      redeemBy: 1798790399,
    });
    fake.state.promos.set('promo_a', promo());
    fake.state.promos.set(
      'promo_other',
      promo({ id: 'promo_other', code: 'SPRING', workshop: 'other' }),
    );
    fake.state.promos.set(
      'promo_code',
      promo({ id: 'promo_code', code: 'early20270123', workshop: null }),
    );
    fake.state.promos.set(
      'promo_off',
      promo({ id: 'promo_off', active: false }),
    );
    const seen = await observe(fake, desired);
    expect(seen.product).toEqual({
      id: PRODUCT,
      name: 'Beginner Heels Workshop',
      active: true,
    });
    expect(seen.activePrices.map((p) => p.id)).toEqual(['price_a']);
    expect(seen.priceHoldingKey?.id).toBe('price_a');
    expect(seen.links.map((l) => l.id)).toEqual(['plink_a']);
    expect(seen.coupon?.id).toBe(COUPON);
    expect(seen.promos.map((p) => p.id)).toEqual(['promo_a', 'promo_code']);
  });

  it('does not look for prices of a product that is not there, nor a coupon nobody wants', async () => {
    const fake = new FakeStripe();
    fake.state.prices.set('price_a', price());
    fake.state.promos.set(
      'promo_other',
      promo({ id: 'promo_other', code: 'SPRING', workshop: 'other' }),
    );
    const seen = await observe(fake, withoutEarlyBird);
    expect(seen.activePrices).toEqual([]);
    expect(seen.priceHoldingKey?.id).toBe('price_a');
    expect(seen.coupon).toBeUndefined();
    expect(seen.promos).toEqual([]);
    expect(fake.calls).toEqual([
      'getProduct',
      'listPrices',
      'listLinks',
      'listActivePromoCodes',
    ]);
  });
});
