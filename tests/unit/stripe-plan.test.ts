import { describe, expect, it } from 'vitest';
import { checkoutCollection } from '../../src/stripe/desired';
import { apply, observe } from '../../src/stripe/apply';
import {
  desiredFrom,
  placesReturnedOn,
  tierOf,
} from '../../src/stripe/desired';
import { FakeStripe } from '../../src/stripe/fake';
import type {
  Observed,
  ObservedLink,
  ObservedPrice,
  ObservedPromo,
  Tier,
} from '../../src/stripe/model';
import { closingSteps, ownsPromo, plan } from '../../src/stripe/plan';
import { renderAction, renderPlan } from '../../src/stripe/render';
import {
  AFTER,
  BEFORE,
  desired,
  desiredAfter,
  FIRST_LATE_MOMENT,
  LAST_EARLY_MOMENT,
  SITE,
  withoutEarlyBird,
  withTestBooking,
  workshopWith,
} from './stripe-support';

const KEY = 'beginner-heels-2027-01-23';
const EARLY_KEY = `${KEY}-early`;
const PRODUCT = 'workshop-beginner-heels-workshop';
const SOLD_OUT = 'Sorry, Beginner Heels Workshop is sold out.';
const EARLY_ENDED =
  'This early-bird link is closed. See the workshop page for the current price and places.';

const nothing: Observed = {
  product: undefined,
  activePrices: [],
  keyHolders: [],
  links: [],
  coupon: undefined,
  promos: [],
};

const price = (over: Partial<ObservedPrice> = {}): ObservedPrice => ({
  id: 'price_s',
  productId: PRODUCT,
  amount: 6500,
  currency: 'usd',
  lookupKey: KEY,
  active: true,
  ...over,
});

const earlyPrice = (over: Partial<ObservedPrice> = {}): ObservedPrice =>
  price({ id: 'price_e', amount: 5000, lookupKey: EARLY_KEY, ...over });

const link = (tier: Tier, over: Partial<ObservedLink> = {}): ObservedLink => ({
  id: tier === 'early' ? 'plink_e' : 'plink_s',
  active: true,
  url: `https://buy.stripe.com/${tier}`,
  created: tier === 'early' ? 100 : 101,
  priceId: tier === 'early' ? 'price_e' : 'price_s',
  lineItemId: tier === 'early' ? 'li_e' : 'li_s',
  quantity: 1,
  adjustableQuantityEnabled: false,
  limit: tier === 'early' ? 49 : 1,
  count: 0,
  redirectUrl: tierOf(desired, tier)?.link.redirectUrl ?? null,
  inactiveMessage: tier === 'early' ? EARLY_ENDED : SOLD_OUT,
  allowPromotionCodes: false,
  automaticTax: false,
  termsRequired: true,
  ...checkoutCollection(KEY),
  paymentMethodTypes: ['card', 'cashapp'],
  metadata: { workshop: KEY, tier },
  ...over,
});

const early = (over: Partial<ObservedLink> = {}) => link('early', over);
const standard = (over: Partial<ObservedLink> = {}) => link('standard', over);

const desiredOn = desiredFrom(workshopWith(withTestBooking), SITE, BEFORE);

const promo = (over: Partial<ObservedPromo> = {}): ObservedPromo => ({
  id: 'promo_a',
  active: true,
  couponId: 'c1',
  couponManaged: false,
  workshop: null,
  expiresAt: 1798790399,
  maxRedemptions: null,
  timesRedeemed: 0,
  ...over,
});

const settled: Observed = {
  product: { id: PRODUCT, name: 'Beginner Heels Workshop', active: true },
  activePrices: [earlyPrice(), price()],
  keyHolders: [earlyPrice(), price()],
  links: [early(), standard()],
  coupon: undefined,
  promos: [],
};

const settledWith = (over: Partial<Observed>): Observed => ({
  ...settled,
  ...over,
});

const linkUpdates = (actions: ReturnType<typeof plan>) =>
  actions.filter((a) => a.kind === 'updateLink');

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
        kind: 'setPromoActive',
        promo: promo({ id: 'promo_9' }),
        active: false,
      }),
    ).toBe('~ promo code  promo_9  active=false');
    expect(
      renderAction({
        kind: 'deactivateLink',
        link: standard({ id: 'plink_old' }),
      }),
    ).toBe('- link  plink_old  deactivate');
  });

  it('names the tier and the limit of a new link', () => {
    const settings = {
      redirectUrl: 'https://r.example/t',
      inactiveMessage: 'm',
      allowPromotionCodes: false,
      automaticTax: false as const,
      termsRequired: true,
      ...checkoutCollection(KEY),
      paymentMethodTypes: ['card', 'cashapp'],
      metadata: {},
    };
    expect(
      renderAction({
        kind: 'createLink',
        tier: 'early',
        priceId: null,
        priceLookupKey: EARLY_KEY,
        limit: 49,
        settings,
      }),
    ).toBe(
      '+ link early  limit=49  waiver=required  payment_methods=card,cashapp  name=required  customer=always  payment_label=workshop=beginner-heels-2027-01-23  custom_fields=instagram  redirect=https://r.example/t',
    );
    expect(
      renderAction({
        kind: 'createLink',
        tier: 'standard',
        priceId: 'price_s',
        priceLookupKey: KEY,
        limit: 1,
        settings: { ...settings, termsRequired: false },
      }),
    ).toBe(
      '+ link standard  limit=1  waiver=none  payment_methods=card,cashapp  name=required  customer=always  payment_label=workshop=beginner-heels-2027-01-23  custom_fields=instagram  redirect=https://r.example/t',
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

describe('renderPlan', () => {
  it('says there is nothing to do, or lists one line per action in order', () => {
    expect(renderPlan([])).toEqual(['no changes']);
    expect(
      renderPlan([
        { kind: 'createProduct', id: 'a', name: 'A' },
        { kind: 'deactivateLink', link: standard({ id: 'plink_z' }) },
      ]),
    ).toEqual(['+ product  a  "A"', '- link  plink_z  deactivate']);
  });
});

describe('desiredFrom', () => {
  it('derives both tiers from the workshop file before the cut-off', () => {
    expect(desired).toEqual({
      product: { id: PRODUCT, name: 'Beginner Heels Workshop' },
      workshop: KEY,
      capacity: 50,
      testBooking: {
        enabled: false,
        limit: 10,
        couponId: `test-${KEY}-10`,
        promoExpiresAt: 1800734400,
        asOf: 1797768000,
        link: {
          redirectUrl:
            'https://workshop.example/thanks/?session_id={CHECKOUT_SESSION_ID}',
          inactiveMessage: 'This test link is closed.',
          allowPromotionCodes: true,
          automaticTax: false,
          termsRequired: true,
          paymentMethodTypes: ['card', 'cashapp'],
          metadata: { workshop: KEY, test_booking: 'true' },
          nameRequired: true,
          customerCreation: 'always',
          paymentMetadata: { workshop: KEY },
          customFields: [
            {
              key: 'instagram',
              label: 'Instagram handle',
              type: 'text',
              optional: true,
            },
          ],
        },
      },
      earlyEnds: '1798790399',
      tiers: [
        {
          tier: 'early',
          price: { amount: 5000, currency: 'usd', lookupKey: EARLY_KEY },
          link: {
            redirectUrl:
              'https://workshop.example/thanks/?session_id={CHECKOUT_SESSION_ID}',
            inactiveMessage: EARLY_ENDED,
            allowPromotionCodes: false,
            automaticTax: false,
            termsRequired: true,
            paymentMethodTypes: ['card', 'cashapp'],
            metadata: { workshop: KEY, tier: 'early' },
            nameRequired: true,
            customerCreation: 'always',
            paymentMetadata: { workshop: KEY },
            customFields: [
              {
                key: 'instagram',
                label: 'Instagram handle',
                type: 'text',
                optional: true,
              },
            ],
          },
        },
        {
          tier: 'standard',
          price: { amount: 6500, currency: 'usd', lookupKey: KEY },
          link: {
            redirectUrl:
              'https://workshop.example/thanks/?session_id={CHECKOUT_SESSION_ID}',
            inactiveMessage: SOLD_OUT,
            allowPromotionCodes: false,
            automaticTax: false,
            termsRequired: true,
            paymentMethodTypes: ['card', 'cashapp'],
            metadata: { workshop: KEY, tier: 'standard' },
            nameRequired: true,
            customerCreation: 'always',
            paymentMetadata: { workshop: KEY },
            customFields: [
              {
                key: 'instagram',
                label: 'Instagram handle',
                type: 'text',
                optional: true,
              },
            ],
          },
        },
      ],
    });
  });

  it('has the early tier at the last early second and not one second later', () => {
    const at = (now: Date) =>
      desiredFrom(workshopWith({}), SITE, now).tiers.map((t) => t.tier);
    expect(at(LAST_EARLY_MOMENT)).toEqual(['early', 'standard']);
    expect(at(FIRST_LATE_MOMENT)).toEqual(['standard']);
    expect(at(AFTER)).toEqual(['standard']);
    expect(desiredAfter.tiers.map((t) => t.tier)).toEqual(['standard']);
  });

  it('has only the standard tier without an early bird, and trims trailing slashes', () => {
    const plain = desiredFrom(
      workshopWith({ earlyBird: undefined }),
      `${SITE}//`,
      BEFORE,
    );
    expect(plain.tiers.map((t) => t.tier)).toEqual(['standard']);
    expect(plain.tiers[0]?.link.redirectUrl).toBe(
      'https://workshop.example/thanks/?session_id={CHECKOUT_SESSION_ID}',
    );
  });

  it('never turns on the promotion code box, on any tier', () => {
    for (const want of [desired, desiredAfter, withoutEarlyBird]) {
      for (const t of want.tiers) {
        expect(t.link.allowPromotionCodes).toBe(false);
      }
    }
  });
});

describe('plan on an empty account', () => {
  it('creates both prices, then both links, with the shared pool split between them', () => {
    expect(plan(desired, nothing)).toEqual([
      { kind: 'createProduct', id: PRODUCT, name: 'Beginner Heels Workshop' },
      {
        kind: 'createPrice',
        productId: PRODUCT,
        amount: 5000,
        currency: 'usd',
        lookupKey: EARLY_KEY,
        transferLookupKey: false,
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
        tier: 'early',
        priceId: null,
        priceLookupKey: EARLY_KEY,
        limit: 49,
        settings: tierOf(desired, 'early')?.link,
      },
      {
        kind: 'createLink',
        tier: 'standard',
        priceId: null,
        priceLookupKey: KEY,
        limit: 1,
        settings: tierOf(desired, 'standard')?.link,
      },
    ]);
  });

  it('makes only the standard price and link after the cut-off, with every place on it', () => {
    expect(plan(desiredAfter, nothing).map((a) => a.kind)).toEqual([
      'createProduct',
      'createPrice',
      'createLink',
    ]);
    expect(
      plan(desiredAfter, nothing).find((a) => a.kind === 'createLink'),
    ).toMatchObject({ tier: 'standard', limit: 50 });
  });

  it('makes only the standard price and link without an early bird', () => {
    expect(plan(withoutEarlyBird, nothing).map((a) => a.kind)).toEqual([
      'createProduct',
      'createPrice',
      'createLink',
    ]);
    expect(
      plan(withoutEarlyBird, nothing).find((a) => a.kind === 'createLink'),
    ).toMatchObject({ tier: 'standard', limit: 50 });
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
});

describe('plan on prices', () => {
  const differing: [string, Partial<ObservedPrice>][] = [
    ['amount', { amount: 6400 }],
    ['currency', { currency: 'eur' }],
    ['lookup key', { lookupKey: 'other' }],
  ];

  it.each(differing)(
    'a standard price with another %s is replaced and then deactivated',
    (_name, over) => {
      const stale = price({ id: 'price_old', ...over });
      expect(
        plan(
          desired,
          settledWith({
            activePrices: [earlyPrice(), stale],
            keyHolders: [earlyPrice()],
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

  it('replaces an early price with another amount without touching the standard price', () => {
    const stale = earlyPrice({ id: 'price_old', amount: 4500 });
    expect(
      plan(
        desired,
        settledWith({
          activePrices: [stale, price()],
          keyHolders: [stale, price()],
          links: [],
        }),
      ).filter((a) => a.kind.endsWith('Price')),
    ).toEqual([
      {
        kind: 'createPrice',
        productId: PRODUCT,
        amount: 5000,
        currency: 'usd',
        lookupKey: EARLY_KEY,
        transferLookupKey: true,
      },
      { kind: 'deactivatePrice', price: stale },
    ]);
  });

  it('moves the lookup key when another price holds it', () => {
    const holder = price({ id: 'price_old', amount: 5000 });
    expect(
      plan(
        desired,
        settledWith({
          activePrices: [earlyPrice(), holder],
          keyHolders: [earlyPrice(), holder],
          links: [],
        }),
      ).find((a) => a.kind === 'createPrice'),
    ).toMatchObject({ lookupKey: KEY, transferLookupKey: true });
  });

  it('keeps the matching prices and deactivates every other active one, in order', () => {
    const s1 = price({ id: 'price_s1', amount: 1 });
    const s2 = price({ id: 'price_s2', amount: 2, lookupKey: null });
    expect(
      plan(
        desired,
        settledWith({
          activePrices: [s1, earlyPrice(), price(), s2],
        }),
      ),
    ).toEqual([
      { kind: 'deactivatePrice', price: s1 },
      { kind: 'deactivatePrice', price: s2 },
    ]);
  });

  it('deactivates the early price after the cut-off, once its link is off', () => {
    const actions = plan(desiredAfter, settled);
    const kinds = actions.map((a) => a.kind);
    expect(actions).toContainEqual({
      kind: 'deactivatePrice',
      price: earlyPrice(),
    });
    expect(kinds.indexOf('deactivateLink')).toBeLessThan(
      kinds.indexOf('deactivatePrice'),
    );
  });
});

describe('plan on promotion codes, switch off', () => {
  it('leaves an unrelated active code alone, with the switch on and off', () => {
    const unrelated = promo({ id: 'promo_dash', couponId: 'dashboard-10' });
    for (const want of [desired, desiredOn]) {
      const actions = plan(want, settledWith({ promos: [unrelated] }));
      expect(actions.filter((a) => a.kind === 'setPromoActive')).toEqual([]);
    }
  });

  it.each([
    ['our workshop metadata on another coupon', { workshop: KEY }],
    ['a coupon our sync made', { couponManaged: true }],
    ['an old limit of our coupon scheme', { couponId: `test-${KEY}-7` }],
  ])('deactivates a code with %s, and only that one', (_name, over) => {
    const ours = promo({ id: 'promo_b', couponId: 'c2', ...over });
    const unrelated = promo({ id: 'promo_dash', couponId: 'dashboard-10' });
    for (const want of [desired, desiredOn]) {
      const actions = plan(want, settledWith({ promos: [unrelated, ours] }));
      expect(actions.filter((a) => a.kind === 'setPromoActive')).toEqual([
        { kind: 'setPromoActive', promo: ours, active: false },
      ]);
    }
  });

  it('does not mistake a coupon of another workshop for ours', () => {
    const other = promo({ id: 'promo_o', couponId: `test-other-${KEY}-10` });
    const longer = promo({ id: 'promo_p', couponId: `test-${KEY}-x-10` });
    expect(
      plan(desired, settledWith({ promos: [other, longer] })).filter(
        (a) => a.kind === 'setPromoActive',
      ),
    ).toEqual([]);
  });

  it('leaves alone a managed code that carries another workshop', () => {
    const sibling = promo({
      id: 'promo_sib',
      couponId: 'test-sibling-10',
      couponManaged: true,
      workshop: 'sibling',
    });
    for (const want of [desired, desiredOn]) {
      expect(
        plan(want, settledWith({ promos: [sibling] })).filter(
          (a) => a.kind === 'setPromoActive',
        ),
      ).toEqual([]);
    }
  });

  it('says which codes it leaves alone with ownsPromo', () => {
    expect(
      ownsPromo(promo({ workshop: 'other', couponManaged: true }), KEY),
    ).toBe(false);
    expect(ownsPromo(promo(), KEY)).toBe(false);
    expect(ownsPromo(promo({ workshop: KEY }), KEY)).toBe(true);
    expect(ownsPromo(promo({ workshop: 'other' }), KEY)).toBe(false);
    expect(ownsPromo(promo({ couponManaged: true }), KEY)).toBe(true);
    expect(ownsPromo(promo({ couponId: `test-${KEY}-99` }), KEY)).toBe(true);
  });

  it('plans no coupon, promotion code or test link with the switch off', () => {
    for (const observed of [nothing, settled]) {
      for (const want of [desired, desiredAfter, withoutEarlyBird]) {
        const kinds: string[] = plan(want, observed).map((a) => a.kind);
        expect(kinds).not.toContain('createCoupon');
        expect(kinds).not.toContain('createPromo');
        expect(kinds).not.toContain('deleteCoupon');
        expect(kinds).not.toContain('createTestLink');
      }
    }
  });
});

describe('plan on links', () => {
  it('ignores links that belong to another workshop', () => {
    const foreign = standard({
      id: 'plink_f',
      metadata: { workshop: 'other' },
    });
    const bare = standard({ id: 'plink_g', metadata: {} });
    expect(
      plan(
        desired,
        settledWith({ links: [foreign, bare, early(), standard()] }),
      ),
    ).toEqual([]);
  });

  it('reads a link that has no tier as the standard link', () => {
    const legacy = standard({ metadata: { workshop: KEY } });
    expect(plan(desired, settledWith({ links: [early(), legacy] }))).toEqual(
      [],
    );
  });

  const drifts: [string, Tier, Partial<ObservedLink>, object][] = [
    ['limit', 'standard', { limit: 49 }, { limit: 1 }],
    ['limit', 'early', { limit: 50 }, { limit: 49 }],
    ['unlimited', 'standard', { limit: null }, { limit: 1 }],
    [
      'redirect',
      'early',
      { redirectUrl: null },
      { redirectUrl: tierOf(desired, 'early')?.link.redirectUrl },
    ],
    [
      'inactive message',
      'standard',
      { inactiveMessage: 'x' },
      { inactiveMessage: SOLD_OUT },
    ],
    [
      'inactive message',
      'early',
      { inactiveMessage: SOLD_OUT },
      { inactiveMessage: EARLY_ENDED },
    ],
    [
      'promotion codes',
      'early',
      { allowPromotionCodes: true },
      { allowPromotionCodes: false },
    ],
    [
      'promotion codes',
      'standard',
      { allowPromotionCodes: true },
      { allowPromotionCodes: false },
    ],
    [
      'automatic tax',
      'standard',
      { automaticTax: true },
      { automaticTax: false },
    ],
    ['quantity', 'early', { quantity: 2 }, { fixLineItem: 'li_e' }],
    [
      'adjustable quantity',
      'standard',
      { adjustableQuantityEnabled: true },
      { fixLineItem: 'li_s' },
    ],
  ];

  it.each(drifts)(
    'puts back a drifted %s on the %s link and nothing else',
    (_n, tier, over, changes) => {
      const links = [
        tier === 'early' ? early(over) : early(),
        tier === 'standard' ? standard(over) : standard(),
      ];
      expect(plan(desired, settledWith({ links }))).toEqual([
        {
          kind: 'updateLink',
          id: tier === 'early' ? 'plink_e' : 'plink_s',
          changes,
        },
      ]);
    },
  );

  it('puts back several drifted settings in one update', () => {
    expect(
      plan(
        desired,
        settledWith({
          links: [
            early(),
            standard({ limit: 7, quantity: 3, automaticTax: true }),
          ],
        }),
      ),
    ).toEqual([
      {
        kind: 'updateLink',
        id: 'plink_s',
        changes: { limit: 1, automaticTax: false, fixLineItem: 'li_s' },
      },
    ]);
  });

  it('keeps the oldest active link of a tier, breaking ties by id, and deactivates the rest in that order', () => {
    const oldest = standard({ id: 'plink_b', created: 1 });
    const tieA = standard({ id: 'plink_a', created: 5 });
    const tieC = standard({ id: 'plink_c', created: 5 });
    const newest = standard({ id: 'plink_d', created: 9 });
    expect(
      plan(
        desired,
        settledWith({ links: [early(), newest, tieC, oldest, tieA] }),
      ),
    ).toEqual([
      { kind: 'deactivateLink', link: tieA },
      { kind: 'deactivateLink', link: tieC },
      { kind: 'deactivateLink', link: newest },
    ]);
  });

  it('counts a sale on a tier against the whole pool, whatever the tier', () => {
    const sold = early({ count: 10 });
    expect(plan(desired, settledWith({ links: [sold, standard()] }))).toEqual(
      [],
    );
  });

  it('sells a refunded place again when the live account returns it', () => {
    const sold = early({ count: 10 });
    expect(
      plan(
        { ...desired, placesReturned: 1 },
        settledWith({ links: [sold, standard()] }),
      ),
    ).toEqual([{ kind: 'updateLink', id: 'plink_e', changes: { limit: 50 } }]);
  });

  it('never returns more places than were paid for', () => {
    expect(
      plan(
        { ...desired, placesReturned: 5 },
        settledWith({ links: [early({ count: 0 }), standard()] }),
      ),
    ).toEqual([]);
  });

  it('gives the standard link another place when it sells its one, and takes it from the early link first', () => {
    const closed = standard({ active: false, count: 1 });
    const actions = plan(
      desired,
      settledWith({ links: [early({ count: 10 }), closed] }),
    );
    expect(actions).toEqual([
      { kind: 'updateLink', id: 'plink_e', changes: { limit: 48 } },
      {
        kind: 'updateLink',
        id: 'plink_s',
        changes: { limit: 2, active: true },
      },
    ]);
  });

  it('leaves a sold-out account alone and makes no new link', () => {
    expect(
      plan(
        desired,
        settledWith({
          links: [
            early({ active: false, count: 49 }),
            standard({ active: false, count: 1 }),
          ],
        }),
      ),
    ).toEqual([]);
  });

  it('closes the standard link and gives the last place to the early link, closing first', () => {
    const open = standard({ count: 0, limit: 1 });
    const full = early({ count: 49, limit: 49 });
    expect(plan(desired, settledWith({ links: [full, open] }))).toEqual([
      { kind: 'deactivateLink', link: open },
      { kind: 'updateLink', id: 'plink_e', changes: { limit: 50 } },
    ]);
  });

  it('reopens a full early link when only one place is left and the standard link holds none', () => {
    const observed = settledWith({
      links: [
        early({ active: false, count: 49, limit: 49 }),
        standard({ active: false, count: 0, limit: 1 }),
      ],
    });
    expect(plan(desired, observed)).toEqual([
      {
        kind: 'updateLink',
        id: 'plink_e',
        changes: { limit: 50, active: true },
      },
    ]);
  });

  it('plans no write that sets a limit below a link’s own count', () => {
    for (const earlyCount of [0, 1, 20, 49]) {
      for (const standardCount of [0, 1]) {
        const observed = settledWith({
          links: [
            early({ count: earlyCount, limit: 49 }),
            standard({ count: standardCount, limit: 1 }),
          ],
        });
        for (const want of [desired, desiredAfter]) {
          for (const action of linkUpdates(plan(want, observed))) {
            const target = observed.links.find((l) => l.id === action.id);
            const limit = action.changes.limit ?? Infinity;
            expect(limit).toBeGreaterThanOrEqual(target?.count ?? 0);
          }
        }
      }
    }
  });

  it('makes a link for a kept price when the old link is inactive and on another price', () => {
    const old = standard({
      id: 'plink_old',
      priceId: 'price_old',
      active: false,
      count: 3,
    });
    const actions = plan(desired, settledWith({ links: [early(), old] }));
    expect(actions).toEqual([
      {
        kind: 'updateLink',
        id: 'plink_e',
        changes: { limit: 46 },
      },
      {
        kind: 'createLink',
        tier: 'standard',
        priceId: 'price_s',
        priceLookupKey: KEY,
        limit: 1,
        settings: tierOf(desired, 'standard')?.link,
      },
    ]);
  });

  it('replaces an active link whose waiver setting differs, counting its sales against the pool', () => {
    const noWaiver = early({ termsRequired: false, count: 4 });
    expect(
      plan(desired, settledWith({ links: [noWaiver, standard()] })),
    ).toEqual([
      { kind: 'deactivateLink', link: noWaiver, swap: true },
      {
        kind: 'createLink',
        tier: 'early',
        priceId: 'price_e',
        priceLookupKey: EARLY_KEY,
        limit: 45,
        settings: tierOf(desired, 'early')?.link,
      },
    ]);
  });

  it('never reopens a closed link that has the wrong waiver setting', () => {
    const closed = standard({ termsRequired: false, active: false, count: 1 });
    const actions = plan(desired, settledWith({ links: [early(), closed] }));
    expect(actions.map((a) => a.kind)).toContain('createLink');
    expect(
      actions.some((a) => a.kind === 'updateLink' && a.id === 'plink_s'),
    ).toBe(false);
  });

  it.each([
    ['null (the account default)', null],
    ['a different set', ['card', 'cashapp', 'wechat_pay']],
    ['a subset', ['card']],
  ])(
    'updates a link whose payment methods are %s to the pinned set',
    (_n, observed) => {
      const wrong = standard({ paymentMethodTypes: observed });
      expect(plan(desired, settledWith({ links: [early(), wrong] }))).toEqual([
        {
          kind: 'updateLink',
          id: 'plink_s',
          changes: { paymentMethodTypes: ['card', 'cashapp'] },
        },
      ]);
    },
  );

  it('reopens a switched-off link and fixes its payment methods in one update', () => {
    const off = standard({ active: false, paymentMethodTypes: null });
    expect(plan(desired, settledWith({ links: [early(), off] }))).toEqual([
      {
        kind: 'updateLink',
        id: 'plink_s',
        changes: { paymentMethodTypes: ['card', 'cashapp'], active: true },
      },
    ]);
  });

  it('plans nothing when the same payment methods come back in another order', () => {
    const reordered = standard({ paymentMethodTypes: ['cashapp', 'card'] });
    expect(plan(desired, settledWith({ links: [early(), reordered] }))).toEqual(
      [],
    );
  });

  it('pins the methods the file lists, sorted, on every tier', () => {
    const cardOnly = desiredFrom(
      workshopWith({ paymentMethods: ['card'] }),
      SITE,
      BEFORE,
    );
    expect(cardOnly.tiers.map((t) => t.link.paymentMethodTypes)).toEqual([
      ['card'],
      ['card'],
    ]);
    const flipped = desiredFrom(
      workshopWith({ paymentMethods: ['cashapp', 'card'] }),
      SITE,
      BEFORE,
    );
    expect(flipped.tiers.map((t) => t.link.paymentMethodTypes)).toEqual([
      ['card', 'cashapp'],
      ['card', 'cashapp'],
    ]);
    expect(
      plan(cardOnly, settled)
        .filter((a) => a.kind === 'updateLink')
        .map((a) => a.id),
    ).toEqual(['plink_e', 'plink_s']);
  });

  it('asks for the waiver on new links only when the file does', () => {
    const optional = desiredFrom(
      workshopWith({ waiverRequired: false }),
      SITE,
      BEFORE,
    );
    const actions = plan(optional, settled);
    expect(actions.filter((a) => a.kind === 'deactivateLink')).toHaveLength(2);
    const made = actions.filter((a) => a.kind === 'createLink');
    expect(made).toHaveLength(2);
    for (const m of made) {
      expect(m).toMatchObject({ settings: { termsRequired: false } });
    }
  });
});

describe('plan at the cut-off', () => {
  it('deactivates the early link and its price, and gives every remaining place to the standard link', () => {
    const observed = settledWith({
      links: [early({ count: 10 }), standard()],
    });
    const actions = plan(desiredAfter, observed);
    expect(actions).toEqual([
      {
        kind: 'deactivateLink',
        link: early({ count: 10 }),
        retire: '1798790399',
      },
      { kind: 'updateLink', id: 'plink_s', changes: { limit: 40 } },
      { kind: 'deactivatePrice', price: earlyPrice() },
    ]);
  });

  it('plans nothing once the early link and price are already off', () => {
    const observed = settledWith({
      activePrices: [price()],
      links: [
        early({
          active: false,
          count: 10,
          limit: 10,
          metadata: {
            workshop: KEY,
            tier: 'early',
            early_ended: '1798790399',
            early_settled: '1798790399',
          },
        }),
        standard({ limit: 40 }),
      ],
    });
    expect(plan(desiredAfter, observed)).toEqual([]);
  });

  it('settles a stamped early link with a metadata write last, and writes no limit', () => {
    const stamped = (settledMark?: string) =>
      early({
        active: false,
        count: 10,
        limit: 10,
        metadata: {
          workshop: KEY,
          tier: 'early',
          early_ended: '1798790399',
          ...(settledMark === undefined ? {} : { early_settled: settledMark }),
        },
      });
    for (const mark of [undefined, '1700000000']) {
      const actions = plan(
        desiredAfter,
        settledWith({
          activePrices: [price()],
          links: [stamped(mark), standard({ limit: 1 })],
        }),
      );
      expect(actions.at(-1)).toEqual({
        kind: 'updateLink',
        id: 'plink_e',
        changes: { metadata: { early_settled: '1798790399' } },
      });
      expect(
        actions.filter(
          (a) =>
            a.kind === 'updateLink' &&
            a.id === 'plink_e' &&
            'limit' in a.changes,
        ),
      ).toEqual([]);
    }
    const observed = settledWith({
      activePrices: [price()],
      links: [stamped(), standard()],
    });
    expect(
      closingSteps(plan(desiredAfter, observed), observed, 50),
    ).not.toContainEqual(expect.objectContaining({ id: 'plink_e' }));
  });

  it('turns off an early link that is still active after the deadline, whatever else is true', () => {
    const observed = settledWith({
      activePrices: [price()],
      links: [early(), standard({ limit: 50 })],
    });
    const actions = plan(desiredAfter, observed);
    expect(actions).toContainEqual({
      kind: 'deactivateLink',
      link: early(),
      retire: '1798790399',
    });
  });

  it('never leaves the early link alive when the file has no early bird', () => {
    const actions = plan(withoutEarlyBird, settled);
    expect(actions).toContainEqual({ kind: 'deactivateLink', link: early() });
    expect(actions).toContainEqual({
      kind: 'deactivatePrice',
      price: earlyPrice(),
    });
  });
});

describe('plan: the shared pool and the order of limit changes', () => {
  const grid: [string, Observed, 'before' | 'after', Record<string, number>][] =
    [
      ['R=50', settled, 'before', { plink_e: 49, plink_s: 1 }],
      [
        'R=1 with the early link still open',
        settledWith({
          links: [
            early({ count: 48 }),
            standard({ active: false, limit: 1, count: 1 }),
          ],
        }),
        'before',
        { plink_e: 49 },
      ],
      [
        'R=1 with the early link already closed',
        settledWith({
          links: [
            early({ active: false, count: 49 }),
            standard({ limit: 1, count: 0 }),
          ],
        }),
        'before',
        { plink_e: 50 },
      ],
      [
        'R=0',
        settledWith({
          links: [
            early({ active: false, count: 49 }),
            standard({ active: false, limit: 1, count: 1 }),
          ],
        }),
        'before',
        {},
      ],
      [
        'after the cut-off, 10 sold',
        settledWith({ links: [early({ count: 10 }), standard()] }),
        'after',
        { plink_s: 40 },
      ],
    ];

  it.each(grid)(
    '%s ends with limits that add up to the places left',
    async (_name, observed, when, limits) => {
      const want = when === 'before' ? desired : desiredAfter;
      const fake = new FakeStripe();
      fake.state.products.set(PRODUCT, {
        id: PRODUCT,
        name: 'Beginner Heels Workshop',
        active: true,
      });
      for (const p of observed.activePrices)
        fake.state.prices.set(p.id, structuredClone(p));
      for (const l of observed.links)
        fake.state.links.set(l.id, structuredClone(l));
      await apply(fake, plan(want, await observe(fake, want)));
      const active = [...fake.state.links.values()].filter((l) => l.active);
      for (const [id, limit] of Object.entries(limits)) {
        expect(fake.state.links.get(id)?.limit).toBe(limit);
      }
      const sold = [...fake.state.links.values()].reduce(
        (s, l) => s + l.count,
        0,
      );
      const open = active.reduce((s, l) => s + ((l.limit ?? 0) - l.count), 0);
      expect(sold + open).toBeLessThanOrEqual(50);
    },
  );

  it('lowers before it raises when one run changes two limits', () => {
    const observed = settledWith({
      links: [
        early({ count: 10, limit: 49 }),
        standard({ active: false, count: 1 }),
      ],
    });
    const changes = plan(desired, observed).filter(
      (a) => a.kind === 'updateLink',
    );
    expect(changes.map((a) => a.id)).toEqual(['plink_e', 'plink_s']);
    expect(changes[0]?.changes.limit).toBeLessThan(49);
  });

  it('lowers before it raises across the cut-off', () => {
    const observed = settledWith({
      links: [early({ count: 10 }), standard()],
    });
    const kinds = plan(desiredAfter, observed).map((a) =>
      a.kind === 'updateLink' ? `update ${a.id}` : a.kind,
    );
    expect(kinds.indexOf('deactivateLink')).toBeLessThan(
      kinds.indexOf('update plink_s'),
    );
  });

  it('does not count a link of another workshop in the pool', () => {
    const foreign = standard({
      id: 'plink_f',
      count: 30,
      metadata: { workshop: 'other', tier: 'standard' },
    });
    expect(
      plan(desired, settledWith({ links: [early(), standard(), foreign] })),
    ).toEqual([]);
  });
});

describe('plan: where the places go before and after the cut-off', () => {
  const withSold = (earlySold: number, standardSold: number): Observed =>
    settledWith({
      links: [
        early({ count: earlySold, limit: 49, active: true }),
        standard({ count: standardSold, limit: 1, active: true }),
      ],
    });

  const stateFor = (observed: Observed): FakeStripe => {
    const fake = new FakeStripe();
    fake.state.products.set(PRODUCT, {
      id: PRODUCT,
      name: 'Beginner Heels Workshop',
      active: true,
    });
    for (const p of observed.activePrices)
      fake.state.prices.set(p.id, structuredClone(p));
    for (const l of observed.links)
      fake.state.links.set(l.id, structuredClone(l));
    return fake;
  };

  const placesOpen = (fake: FakeStripe, tier: Tier) => {
    const l = fake.state.links.get(tier === 'early' ? 'plink_e' : 'plink_s');
    return l?.active ? (l.limit ?? 0) - l.count : 0;
  };

  const settle = async (observed: Observed, want = desired) => {
    const fake = stateFor(observed);
    await apply(fake, plan(want, await observe(fake, want)));
    return fake;
  };

  it.each([
    [0, 0, 0],
    [1, 1, 0],
    [2, 1, 1],
    [3, 2, 1],
    [50, 49, 1],
  ])(
    'with %i places left before the cut-off, the early link gets %i and the standard link %i',
    async (left, earlyPlaces, standardPlaces) => {
      const sold = 50 - left;
      const fake = await settle(
        settledWith({
          links: [
            early({ count: sold, limit: 49 + sold }),
            standard({ count: 0, limit: 1 }),
          ],
        }),
      );
      expect(placesOpen(fake, 'early')).toBe(earlyPlaces);
      expect(placesOpen(fake, 'standard')).toBe(standardPlaces);
    },
  );

  it('gives the last place to the early link at the early price and switches the standard link off', async () => {
    const fake = await settle(
      settledWith({
        links: [
          early({ count: 48, limit: 49 }),
          standard({ count: 1, limit: 2 }),
        ],
      }),
    );
    expect(placesOpen(fake, 'early')).toBe(1);
    expect(placesOpen(fake, 'standard')).toBe(0);
    expect(fake.state.links.get('plink_s')?.active).toBe(false);
  });

  it('with one place left and none sold on the standard link, it ends on the early link only', async () => {
    const fake = await settle(
      settledWith({
        links: [
          early({ count: 49, limit: 49 }),
          standard({ count: 0, limit: 1 }),
        ],
      }),
    );
    expect(fake.state.links.get('plink_e')?.limit).toBe(50);
    expect(fake.state.links.get('plink_e')?.active).toBe(true);
    expect(fake.state.links.get('plink_s')?.active).toBe(false);
  });

  it('reopens a closed early link when the last place falls to it', async () => {
    const fake = await settle(
      settledWith({
        links: [
          early({ count: 49, limit: 49, active: false }),
          standard({ count: 0, limit: 1 }),
        ],
      }),
    );
    expect(placesOpen(fake, 'early')).toBe(1);
    expect(placesOpen(fake, 'standard')).toBe(0);
  });

  it('after the cut-off the standard link gets every place left and is switched back on', async () => {
    const fake = await settle(
      settledWith({
        links: [
          early({ count: 10, limit: 49 }),
          standard({ count: 1, limit: 1, active: false }),
        ],
      }),
      desiredAfter,
    );
    expect(fake.state.links.get('plink_e')?.active).toBe(false);
    expect(fake.state.links.get('plink_s')?.active).toBe(true);
    expect(placesOpen(fake, 'standard')).toBe(39);
  });

  it('with no early bird the standard link gets every place left', async () => {
    const fake = await settle(
      settledWith({ links: [standard({ count: 4, limit: 5 })] }),
      withoutEarlyBird,
    );
    expect(placesOpen(fake, 'standard')).toBe(46);
  });

  const starts: [string, Observed, typeof desired][] = [
    ['fresh', withSold(0, 0), desired],
    ['early nearly sold', withSold(48, 0), desired],
    ['early sold, standard sold', withSold(48, 1), desired],
    ['one place left', withSold(49, 0), desired],
    ['cut-off, mixed sales', withSold(10, 1), desiredAfter],
  ];

  it.each(starts)(
    'a run that stops after any single write never opens more places than are left (%s)',
    async (_name, observed, want) => {
      const actions = plan(want, observed);
      for (let k = 0; k <= actions.length; k += 1) {
        const fake = stateFor(observed);
        await apply(fake, actions.slice(0, k));
        const links = [...fake.state.links.values()];
        const sold = links.reduce((s, l) => s + l.count, 0);
        const open = links
          .filter((l) => l.active)
          .reduce((s, l) => s + Math.max(0, (l.limit ?? 0) - l.count), 0);
        expect(sold + open).toBeLessThanOrEqual(50);
      }
    },
  );
});

describe('apply', () => {
  it('runs the actions in the order given and reports what each made', async () => {
    const fake = new FakeStripe();
    const actions = plan(desired, nothing);
    const done = await apply(fake, actions);
    expect(fake.calls).toEqual([
      'createProduct',
      'createPrice',
      'createPrice',
      'createLink',
      'createLink',
    ]);
    expect(done.map((d) => d.action)).toEqual(actions);
    expect(done.map((d) => d.id)).toEqual([
      PRODUCT,
      'price_1',
      'price_2',
      'plink_3',
      'plink_5',
    ]);
    const links = [...fake.state.links.values()];
    expect(links.map((l) => [l.priceId, l.limit])).toEqual([
      ['price_1', 49],
      ['price_2', 1],
    ]);
    expect(links.map((l) => l.metadata.tier)).toEqual(['early', 'standard']);
  });

  it('applies updates and deactivations to the right objects', async () => {
    const fake = new FakeStripe();
    fake.state.products.set(PRODUCT, {
      id: PRODUCT,
      name: 'Old',
      active: true,
    });
    fake.state.prices.set('price_s', price());
    const p = promo();
    fake.state.promos.set('promo_a', p);
    const { id: madeId } = await fake.createLink({
      priceId: 'price_s',
      limit: 50,
      redirectUrl: 'r',
      inactiveMessage: 'm',
      allowPromotionCodes: true,
      automaticTax: false,
      termsRequired: true,
      ...checkoutCollection(KEY),
      paymentMethodTypes: ['card', 'cashapp'],
      metadata: { workshop: KEY },
    });
    const made = standard({ id: madeId });
    const done = await apply(fake, [
      { kind: 'updateProduct', id: PRODUCT, from: 'Old', name: 'New' },
      { kind: 'deactivatePrice', price: price() },
      { kind: 'setPromoActive', promo: p, active: false },
      { kind: 'updateLink', id: made.id, changes: { limit: 44 } },
      { kind: 'deactivateLink', link: made },
    ]);
    expect(done.map((d) => d.id)).toEqual([
      PRODUCT,
      'price_s',
      'promo_a',
      made.id,
      made.id,
    ]);
    expect(fake.state.products.get(PRODUCT)?.name).toBe('New');
    expect(fake.state.prices.get('price_s')?.active).toBe(false);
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
          tier: 'standard',
          priceId: null,
          priceLookupKey: KEY,
          limit: 5,
          settings: tierOf(desired, 'standard')?.link ?? {
            redirectUrl: '',
            inactiveMessage: '',
            allowPromotionCodes: false,
            automaticTax: false,
            termsRequired: true,
            ...checkoutCollection(KEY),
            paymentMethodTypes: [],
            metadata: {},
          },
        },
      ]),
    ).rejects.toThrow('plan error: a link needs a price that was not made');
    expect(fake.writeCalls).toBe(0);
  });

  it('puts each new link on the price made for its own tier', async () => {
    const fake = new FakeStripe();
    await apply(fake, plan(desired, nothing));
    const prices = new Map(
      [...fake.state.prices.values()].map((p) => [p.id, p]),
    );
    for (const l of fake.state.links.values()) {
      const tier = l.metadata.tier;
      expect(prices.get(l.priceId)).toMatchObject({
        amount: tier === 'early' ? 5000 : 6500,
        lookupKey: tier === 'early' ? EARLY_KEY : KEY,
      });
    }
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
    fake.state.prices.set('price_s', price());
    fake.state.prices.set('price_e', earlyPrice());
    fake.state.prices.set(
      'price_off',
      price({ id: 'price_off', active: false, lookupKey: null }),
    );
    fake.state.prices.set(
      'price_other',
      price({ id: 'price_other', productId: 'x', lookupKey: 'zzz' }),
    );
    fake.state.links.set('plink_s', standard());
    fake.state.links.set('plink_e', early());
    fake.state.links.set(
      'plink_f',
      standard({ id: 'plink_f', metadata: { workshop: 'other' } }),
    );
    fake.state.promos.set('promo_a', promo());
    fake.state.promos.set(
      'promo_other',
      promo({ id: 'promo_other', couponId: 'c_other' }),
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
    expect(seen.activePrices.map((p) => p.id).sort()).toEqual([
      'price_e',
      'price_s',
    ]);
    expect(seen.keyHolders.map((p) => p.id).sort()).toEqual([
      'price_e',
      'price_s',
    ]);
    expect(seen.links.map((l) => l.id).sort()).toEqual(['plink_e', 'plink_s']);
    expect(seen.promos.map((p) => p.id).sort()).toEqual([
      'promo_a',
      'promo_other',
    ]);
  });

  it('reads the early price holder even after the cut-off, so it can be retired', async () => {
    const fake = new FakeStripe();
    fake.state.products.set(PRODUCT, {
      id: PRODUCT,
      name: 'Beginner Heels Workshop',
      active: true,
    });
    fake.state.prices.set('price_e', earlyPrice());
    fake.state.links.set('plink_e', early());
    const seen = await observe(fake, desiredAfter);
    expect(seen.links.map((l) => l.id)).toEqual(['plink_e']);
    expect(seen.activePrices.map((p) => p.id)).toEqual(['price_e']);
  });

  it('does not look for prices of a product that is not there', async () => {
    const fake = new FakeStripe();
    fake.state.prices.set('price_s', price());
    const seen = await observe(fake, withoutEarlyBird);
    expect(seen.activePrices).toEqual([]);
    expect(seen.keyHolders.map((p) => p.id)).toEqual(['price_s']);
    expect(seen.promos).toEqual([]);
    expect(fake.calls).toEqual([
      'getProduct',
      'listPrices',
      'listPrices',
      'listLinks',
      'getCoupon',
      'listActivePromoCodes',
    ]);
  });
});

describe('placesReturnedOn', () => {
  const returning = { ...workshopWith(withTestBooking), livePlacesReturned: 1 };

  it('returns the places on the live account', () => {
    expect(placesReturnedOn(returning, 'production')).toEqual({
      placesReturned: 1,
    });
  });

  it('returns nothing on the sandbox or offline, which never saw the refund', () => {
    expect(placesReturnedOn(returning, 'development')).toEqual({});
    expect(placesReturnedOn(returning, 'preview')).toEqual({});
  });

  it('leaves the desired state alone when nothing was returned', () => {
    expect(
      placesReturnedOn(workshopWith(withTestBooking), 'production'),
    ).toEqual({});
    expect(desiredFrom(returning, SITE, BEFORE)).not.toHaveProperty(
      'placesReturned',
    );
  });
});
