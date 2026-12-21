import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  REQUIRED_STEPS,
  SCRATCH_PREFIX,
  archivePlan,
  archiveScratch,
  canonical,
  cleanupScope,
  readReal,
  realExists,
  refuseKey,
  sameSnapshot,
  scratchOnly,
  scratchWorkshop,
  snapshotReal,
  step,
  syncScratch,
  verdictOf,
  type Objects,
  type RealIds,
  type Snapshot,
  type Step,
} from '../../src/capacity/proof';
import { workshopSchema } from '../../src/lib/content-schema';
import { observe } from '../../src/stripe/apply';
import { desiredFrom } from '../../src/stripe/desired';
import { FakeStripe } from '../../src/stripe/fake';
import type {
  Action,
  ObservedCoupon,
  ObservedLink,
  ObservedPrice,
  ObservedProduct,
  ObservedPromo,
} from '../../src/stripe/model';
import { plan } from '../../src/stripe/plan';
import { fakeKey } from './fake-keys';
import {
  BEFORE,
  SITE,
  activePromos,
  sync,
  withTestBooking,
  workshopInput,
  workshopWith,
} from './stripe-support';

const real = JSON.parse(
  readFileSync('src/content/workshops/beginner-heels-workshop.json', 'utf8'),
) as Record<string, unknown>;
const REAL: RealIds = {
  slug: String(real.slug),
  lookupKey: String(real.stripeLookupKey),
  productId: `workshop-${String(real.slug)}`,
  priceIds: ['price_real_std', 'price_real_early'],
  linkIds: ['plink_real_std', 'plink_real_early'],
};
const PINNED = 'acct_1Uot77PUNjop5cR2';
const TEST_KEY = fakeKey('sk_test_', 'FAKEFAKE1234wxyz');
const LIVE_KEY = fakeKey('sk_live_', 'FAKEFAKE1234wxyz');

describe('scratchWorkshop', () => {
  const file = scratchWorkshop(real, 'abc1', 2);

  it('changes only identity, capacity, status, early bird and test booking', () => {
    const changed = new Set([
      'slug',
      'title',
      'stripeLookupKey',
      'capacity',
      'status',
      'earlyBird',
      'testBooking',
    ]);
    const keep = (o: Record<string, unknown>) =>
      Object.fromEntries(Object.entries(o).filter(([k]) => !changed.has(k)));
    expect(keep(file)).toEqual(keep(real));
  });

  it('names the slug, title and lookup key with the scratch prefix and run id', () => {
    expect(file.slug).toBe(`${SCRATCH_PREFIX}abc1`);
    expect(String(file.title).startsWith(`${SCRATCH_PREFIX}abc1`)).toBe(true);
    expect(file.stripeLookupKey).toBe(`${SCRATCH_PREFIX}abc1`);
  });

  it('sets the capacity, drops the early bird and turns the test booking off', () => {
    expect(file.capacity).toBe(2);
    expect(file).not.toHaveProperty('earlyBird');
    expect(file.testBooking).toMatchObject({ enabled: false });
  });

  it('copies every other fact from the real file', () => {
    for (const key of ['price', 'currency', 'venue', 'start', 'end', 'hosts']) {
      expect(file[key]).toEqual(real[key]);
    }
  });

  it('is a file the content schema accepts', () => {
    expect(workshopSchema.safeParse(file).success).toBe(true);
  });

  it('does not change the real file it was given', () => {
    expect(real.capacity).not.toBe(2);
    expect(real.slug).toBe(REAL.slug);
  });

  it('refuses a run id or capacity that would break the names', () => {
    expect(() => scratchWorkshop(real, 'A b', 2)).toThrow();
    expect(() => scratchWorkshop(real, 'abc', 0)).toThrow();
    expect(() => scratchWorkshop(real, 'abc', 1.5)).toThrow();
  });
});

describe('refuseKey', () => {
  const good = {
    APP_ENV: 'development',
    STRIPE_SECRET_KEY: TEST_KEY,
    STRIPE_ACCOUNT_ID: PINNED,
  };

  it('accepts a test key in development', () => {
    expect(refuseKey(good)).toEqual({ ok: true, environment: 'development' });
  });

  it('refuses a live key and never shows it', () => {
    const verdict = refuseKey({ ...good, STRIPE_SECRET_KEY: LIVE_KEY });
    expect(verdict).toMatchObject({
      ok: false,
      message: expect.stringMatching(/live key/) as string,
    });
    expect(JSON.stringify(verdict)).not.toContain(LIVE_KEY);
    expect(JSON.stringify(verdict)).not.toContain('FAKEFAKE1234');
  });

  it('refuses a restricted live key', () => {
    const key = fakeKey('rk_live_', 'FAKEFAKE1234wxyz');
    expect(refuseKey({ ...good, STRIPE_SECRET_KEY: key }).ok).toBe(false);
  });

  it('refuses a production environment even with a test key, and never shows the key', () => {
    const verdict = refuseKey({ ...good, APP_ENV: 'production' });
    expect(verdict).toEqual({
      ok: false,
      message: 'the capacity proof never runs when APP_ENV is production',
    });
    expect(JSON.stringify(verdict)).not.toContain(TEST_KEY);
  });

  it('refuses a missing key and another account', () => {
    expect(refuseKey({ ...good, STRIPE_SECRET_KEY: undefined }).ok).toBe(false);
    const other = refuseKey({ ...good, STRIPE_ACCOUNT_ID: 'acct_1AAAA' });
    expect(other.ok).toBe(false);
  });
});

describe('cleanupScope', () => {
  const prefix = `${SCRATCH_PREFIX}abc1`;
  const objects: Objects = {
    products: [
      { id: `workshop-${prefix}` },
      { id: REAL.productId },
      { id: 'workshop-capacity-proof-other' },
      { id: 'prod_unrelated' },
    ],
    prices: [
      { id: 'price_s1', productId: `workshop-${prefix}`, lookupKey: prefix },
      { id: 'price_x', productId: 'prod_unrelated', lookupKey: `${prefix}-x` },
      {
        id: 'price_real_std',
        productId: REAL.productId,
        lookupKey: REAL.lookupKey,
      },
      { id: 'price_other', productId: 'prod_unrelated', lookupKey: 'other' },
    ],
    links: [
      { id: 'plink_s1', metadata: { workshop: prefix } },
      { id: 'plink_real_std', metadata: { workshop: REAL.lookupKey } },
      { id: 'plink_none', metadata: {} },
    ],
  };
  const clean: Objects = {
    products: objects.products.filter(
      (p) => p.id !== 'workshop-capacity-proof-other',
    ),
    prices: objects.prices,
    links: objects.links.filter((l) => l.id !== 'plink_real_std'),
  };

  it('returns only the objects that carry the prefix', () => {
    const scope = cleanupScope(clean, prefix, {
      ...REAL,
      priceIds: [],
      linkIds: [],
      productId: 'x',
    });
    expect(scope.products.map((p) => p.id)).toEqual([`workshop-${prefix}`]);
    expect(scope.prices.map((p) => p.id)).toEqual(['price_s1', 'price_x']);
    expect(scope.links.map((l) => l.id)).toEqual(['plink_s1']);
  });

  it('leaves out an object with no prefix and another run with a different id', () => {
    const scope = cleanupScope(objects, prefix, REAL);
    const all = [...scope.products, ...scope.prices, ...scope.links].map(
      (o) => o.id,
    );
    expect(all).not.toContain('prod_unrelated');
    expect(all).not.toContain('price_other');
    expect(all).not.toContain('plink_none');
    expect(all).not.toContain('workshop-capacity-proof-other');
    for (const id of [REAL.productId, ...REAL.priceIds, ...REAL.linkIds]) {
      expect(all).not.toContain(id);
    }
  });

  it('throws when a real id would be in the scope', () => {
    const wearing: Objects = {
      ...objects,
      links: [{ id: 'plink_real_std', metadata: { workshop: prefix } }],
    };
    expect(() => cleanupScope(wearing, prefix, REAL)).toThrow(/real object/);
  });

  it('throws when the real workshop carries the prefix', () => {
    expect(() =>
      cleanupScope(objects, prefix, { ...REAL, lookupKey: `${prefix}-real` }),
    ).toThrow(/scratch prefix/);
  });

  it('takes the whole scratch prefix, to sweep a crashed earlier run', () => {
    const scope = cleanupScope(objects, SCRATCH_PREFIX, REAL);
    expect(scope.products.map((p) => p.id)).toContain(
      'workshop-capacity-proof-other',
    );
    expect(scope.products.map((p) => p.id)).not.toContain(REAL.productId);
  });

  it('throws on a prefix that is not the scratch prefix', () => {
    expect(() => cleanupScope(objects, '', REAL)).toThrow();
    expect(() => cleanupScope(objects, 'beginner', REAL)).toThrow();
  });
});

describe('snapshotReal and sameSnapshot', () => {
  const KEY = { ...REAL, couponId: 'test-real-55' };
  const product: ObservedProduct = {
    id: REAL.productId,
    name: 'x',
    active: true,
  };
  const price = (
    id: string,
    over: Partial<ObservedPrice> = {},
  ): ObservedPrice => ({
    id,
    productId: REAL.productId,
    amount: 100,
    currency: 'usd',
    lookupKey: REAL.lookupKey,
    active: true,
    ...over,
  });
  const link = (
    id: string,
    over: Partial<ObservedLink> = {},
  ): ObservedLink => ({
    id,
    active: true,
    url: 'https://buy.stripe.com/test_a',
    created: 1_700_000_000,
    priceId: 'price_real_std',
    lineItemId: 'li_real',
    quantity: 1,
    adjustableQuantityEnabled: false,
    limit: 55,
    count: 3,
    redirectUrl: 'https://site.example/thanks/',
    inactiveMessage: 'sold out',
    allowPromotionCodes: true,
    automaticTax: false,
    termsRequired: false,
    paymentMethodTypes: ['card'],
    metadata: { workshop: REAL.lookupKey, role: 'standard' },
    nameRequired: true,
    customerCreation: 'always',
    paymentMetadata: { workshop: REAL.lookupKey },
    customFields: [
      { key: 'instagram', label: 'Instagram', type: 'text', optional: true },
    ],
    ...over,
  });
  const promo = (over: Partial<ObservedPromo> = {}): ObservedPromo => ({
    id: 'promo_real',
    active: true,
    couponId: 'test-real-55',
    couponManaged: true,
    expiresAt: null,
    maxRedemptions: 5,
    timesRedeemed: 0,
    workshop: REAL.lookupKey,
    ...over,
  });
  const coupon: ObservedCoupon = {
    id: 'test-real-55',
    percentOff: 100,
    appliesToProducts: [REAL.productId],
    maxRedemptions: 5,
    timesRedeemed: 1,
    valid: true,
    managed: true,
    workshop: REAL.lookupKey,
  };
  const observed = {
    product,
    prices: [price('price_real_std')],
    links: [link('plink_real_std')],
    coupon,
    promos: [promo()],
  };
  const before = snapshotReal(KEY, observed);

  it('reads the real workshop only, not a scratch one', () => {
    const withScratch = snapshotReal(KEY, {
      ...observed,
      links: [
        ...observed.links,
        link('plink_s1', { metadata: { workshop: `${SCRATCH_PREFIX}abc1` } }),
      ],
    });
    expect(canonical(withScratch)).toBe(canonical(before));
    expect(sameSnapshot(before, withScratch).same).toBe(true);
  });

  it('is the same when nothing changed, whatever the order', () => {
    const again = snapshotReal(KEY, {
      ...observed,
      links: [link('plink_b'), link('plink_a')].reverse(),
    });
    const other = snapshotReal(KEY, {
      ...observed,
      links: [link('plink_a'), link('plink_b')],
    });
    expect(sameSnapshot(again, other).same).toBe(true);
  });

  it('does not depend on the order of the keys inside an entry', () => {
    const reordered: Snapshot = {
      ...before,
      links: before.links.map((l) =>
        Object.fromEntries(Object.entries(l).reverse()),
      ) as unknown as Snapshot['links'],
    };
    expect(sameSnapshot(before, reordered).same).toBe(true);
  });

  it('keeps a price on another product that holds the real lookup key', () => {
    const stray = snapshotReal(KEY, {
      ...observed,
      prices: [
        ...observed.prices,
        price('price_stray', { productId: 'prod_other' }),
      ],
    });
    expect(stray.prices.map((p) => p.id)).toContain('price_stray');
    expect(sameSnapshot(before, stray).same).toBe(false);
  });

  it('leaves out a price of another product with another key', () => {
    const other = snapshotReal(KEY, {
      ...observed,
      prices: [
        ...observed.prices,
        price('price_x', { productId: 'prod_other', lookupKey: 'other' }),
      ],
    });
    expect(sameSnapshot(before, other).same).toBe(true);
  });

  it.each([
    [
      'link deactivated',
      { links: [link('plink_real_std', { active: false })] },
    ],
    ['link count up', { links: [link('plink_real_std', { count: 4 })] }],
    ['link limit down', { links: [link('plink_real_std', { limit: 54 })] }],
    [
      'link url changed',
      { links: [link('plink_real_std', { url: 'https://buy.stripe.com/x' })] },
    ],
    [
      'link redirect changed',
      {
        links: [link('plink_real_std', { redirectUrl: 'https://o.example/' })],
      },
    ],
    [
      'link message changed',
      { links: [link('plink_real_std', { inactiveMessage: 'closed' })] },
    ],
    [
      'link payment methods changed',
      {
        links: [link('plink_real_std', { paymentMethodTypes: ['card', 'x'] })],
      },
    ],
    [
      'link promotion codes switched',
      { links: [link('plink_real_std', { allowPromotionCodes: false })] },
    ],
    [
      'link automatic tax switched',
      { links: [link('plink_real_std', { automaticTax: true })] },
    ],
    [
      'link terms switched',
      { links: [link('plink_real_std', { termsRequired: true })] },
    ],
    [
      'link metadata changed',
      {
        links: [
          link('plink_real_std', {
            metadata: { workshop: REAL.lookupKey, role: 'early' },
          }),
        ],
      },
    ],
    [
      'link name switched',
      { links: [link('plink_real_std', { nameRequired: false })] },
    ],
    [
      'link customer creation changed',
      { links: [link('plink_real_std', { customerCreation: 'if_required' })] },
    ],
    [
      'link payment metadata changed',
      { links: [link('plink_real_std', { paymentMetadata: {} })] },
    ],
    [
      'link custom fields changed',
      { links: [link('plink_real_std', { customFields: [] })] },
    ],
    [
      'link line item changed',
      { links: [link('plink_real_std', { lineItemId: 'li_other' })] },
    ],
    [
      'link quantity changed',
      { links: [link('plink_real_std', { quantity: 2 })] },
    ],
    ['link added', { links: [link('plink_real_std'), link('plink_new')] }],
    ['link removed', { links: [] }],
    [
      'price archived',
      { prices: [price('price_real_std', { active: false })] },
    ],
    [
      'price amount changed',
      { prices: [price('price_real_std', { amount: 101 })] },
    ],
    [
      'price lookup key moved',
      {
        prices: [
          price('price_real_std', { lookupKey: `${REAL.lookupKey}-early` }),
        ],
      },
    ],
    ['price added', { prices: [price('price_real_std'), price('price_new')] }],
    ['product archived', { product: { ...product, active: false } }],
    [
      'product generation stamp changed',
      { product: { ...product, generation: 'g2' } },
    ],
    ['product renamed', { product: { ...product, name: 'y' } }],
    ['product gone', { product: undefined }],
    ['promotion code switched off', { promos: [promo({ active: false })] }],
    ['promotion code redeemed', { promos: [promo({ timesRedeemed: 1 })] }],
    ['promotion code gone', { promos: [] }],
    ['coupon percent changed', { coupon: { ...coupon, percentOff: 50 } }],
    [
      'coupon products changed',
      { coupon: { ...coupon, appliesToProducts: ['prod_other'] } },
    ],
    ['coupon cap changed', { coupon: { ...coupon, maxRedemptions: 9 } }],
    ['coupon redeemed', { coupon: { ...coupon, timesRedeemed: 2 } }],
    ['coupon gone', { coupon: undefined }],
  ])('fails when %s', (_name, change) => {
    const after = snapshotReal(KEY, { ...observed, ...change });
    const result = sameSnapshot(before, after);
    expect(result.same).toBe(false);
    expect(result.differences.length).toBeGreaterThan(0);
  });

  it('says the real workshop exists only with a product, a price and a link', () => {
    expect(realExists(before)).toEqual({
      product: true,
      prices: true,
      links: true,
    });
    const empty = snapshotReal(KEY, {
      product: undefined,
      prices: [],
      links: [],
    });
    expect(realExists(empty)).toEqual({
      product: false,
      prices: false,
      links: false,
    });
  });
});

function first<T>(items: Iterable<T>): T {
  for (const item of items) return item;
  throw new Error('the fake holds nothing of this kind');
}

describe('scratch sync against the fake', () => {
  const PREFIX = `${SCRATCH_PREFIX}abc1`;
  const scratchDesired = (capacity = 2) =>
    desiredFrom(
      workshopSchema.parse(scratchWorkshop(workshopInput, 'abc1', capacity)),
      SITE,
      BEFORE,
    );
  const realState = (fake: FakeStripe) =>
    JSON.stringify({
      products: [...fake.state.products.entries()],
      prices: [...fake.state.prices.entries()],
      links: [...fake.state.links.entries()],
      coupons: [...fake.state.coupons.entries()],
      promos: [...fake.state.promos.entries()],
    });

  async function realFake() {
    const fake = new FakeStripe();
    await sync(fake, desiredFrom(workshopWith(withTestBooking), SITE, BEFORE));
    expect(activePromos(fake)).toHaveLength(1);
    return fake;
  }

  const unchanged = (fake: FakeStripe, was: string) => {
    const state = JSON.parse(realState(fake)) as Record<
      string,
      [string, unknown][]
    >;
    const before = JSON.parse(was) as Record<string, [string, unknown][]>;
    for (const [kind, entries] of Object.entries(before)) {
      for (const [id, value] of entries) {
        expect(state[kind]?.find(([i]) => i === id)?.[1]).toEqual(value);
      }
    }
  };

  const switchOffs = (actions: readonly Action[]) =>
    actions.filter((a) => a.kind === 'setPromoActive' && !a.active);

  it('plans no switch-off of a labelled real promotion code, and leaves every real object as it was', async () => {
    const fake = await realFake();
    const was = realState(fake);
    expect(first(fake.state.promos.values()).workshop).toBe(
      workshopInput.stripeLookupKey,
    );
    expect(
      switchOffs(plan(scratchDesired(), await observe(fake, scratchDesired()))),
    ).toEqual([]);
    const result = await syncScratch(fake, scratchDesired(), PREFIX);
    expect(result).toMatchObject({ dropped: 0, refused: [] });
    expect(result.applied).toBeGreaterThan(0);
    expect(activePromos(fake)).toHaveLength(1);
    unchanged(fake, was);
    const made = [...fake.state.links.values()].filter((l) =>
      l.metadata.workshop?.startsWith(PREFIX),
    );
    expect(made).toHaveLength(1);
    expect(made[0]).toMatchObject({ active: true, limit: 2, count: 0 });
  });

  it('still plans the switch-off of a real promotion code with no label on a managed coupon, and drops and counts it', async () => {
    const fake = await realFake();
    const promo = first(fake.state.promos.values());
    promo.workshop = null;
    expect(promo.couponManaged).toBe(true);
    expect(
      switchOffs(plan(scratchDesired(), await observe(fake, scratchDesired()))),
    ).toHaveLength(1);
    const was = realState(fake);
    const result = await syncScratch(fake, scratchDesired(), PREFIX);
    expect(result).toMatchObject({ dropped: 1, refused: [] });
    expect(result.applied).toBeGreaterThan(0);
    expect(activePromos(fake)).toHaveLength(1);
    expect(activePromos(fake)[0]?.id).toBe(promo.id);
    unchanged(fake, was);
  });

  it('does not touch an unlabelled promotion code on a coupon the sync does not manage', async () => {
    const fake = await realFake();
    const promo = first(fake.state.promos.values());
    promo.workshop = null;
    promo.couponManaged = false;
    const result = await syncScratch(fake, scratchDesired(), PREFIX);
    expect(result).toMatchObject({ dropped: 0, refused: [] });
    expect(promo.active).toBe(true);
  });

  it('is empty a second time', async () => {
    const fake = await realFake();
    await syncScratch(fake, scratchDesired(), PREFIX);
    const writes = fake.writeCalls;
    const again = await syncScratch(fake, scratchDesired(), PREFIX);
    expect(again.applied).toBe(0);
    expect(fake.writeCalls).toBe(writes);
  });

  it('refuses a plan that reaches for a real object and writes nothing', async () => {
    const fake = await realFake();
    const realLink = first(fake.state.links.values());
    const realPrice = first(fake.state.prices.values());
    const realPromo = first(fake.state.promos.values());
    const coupon = first(fake.state.coupons.values());
    const gated = scratchOnly(
      [
        { kind: 'updateLink', id: realLink.id, changes: { limit: 1 } },
        { kind: 'deactivateLink', link: realLink },
        { kind: 'deactivatePrice', price: realPrice },
        { kind: 'setPromoActive', promo: realPromo, active: true },
        { kind: 'deleteCoupon', coupon },
        {
          kind: 'updateProduct',
          id: realPrice.productId,
          from: 'a',
          name: 'b',
        },
      ],
      PREFIX,
      [...fake.state.links.values()],
    );
    expect(gated.allowed).toEqual([]);
    expect(gated.dropped).toEqual([]);
    expect(gated.refused).toHaveLength(6);
    for (const r of gated.refused) {
      expect(r.reason).toContain(r.action.kind);
    }
  });

  describe('refuses each write to a real object on its own', () => {
    const settings = (workshop: string) => {
      const tier = scratchDesired().tiers[0];
      if (tier === undefined) throw new Error('no tier');
      return { ...tier.link, metadata: { ...tier.link.metadata, workshop } };
    };
    const cases: [string, (fake: FakeStripe) => Action, string][] = [
      [
        'createLink for another workshop',
        () => ({
          kind: 'createLink',
          tier: 'standard',
          priceId: null,
          priceLookupKey: PREFIX,
          limit: 2,
          settings: settings('beginner-heels-workshop'),
        }),
        'a link labelled for another workshop',
      ],
      [
        'createTestLink for another workshop',
        () => ({
          kind: 'createTestLink',
          priceId: null,
          priceLookupKey: PREFIX,
          limit: 2,
          settings: settings('beginner-heels-workshop'),
        }),
        'a link labelled for another workshop',
      ],
      [
        'createPrice on a real product',
        () => ({
          kind: 'createPrice',
          productId: `workshop-${workshopInput.slug}`,
          amount: 1,
          currency: 'usd',
          lookupKey: PREFIX,
          transferLookupKey: false,
        }),
        'price',
      ],
      [
        'createPrice with a real lookup key on a scratch product',
        () => ({
          kind: 'createPrice',
          productId: `workshop-${PREFIX}`,
          amount: 1,
          currency: 'usd',
          lookupKey: workshopInput.stripeLookupKey,
          transferLookupKey: true,
        }),
        'price',
      ],
      [
        'createCoupon for another coupon',
        () => ({
          kind: 'createCoupon',
          id: 'test-beginner-heels-workshop-10',
          productId: `workshop-${PREFIX}`,
          maxRedemptions: 1,
          workshop: PREFIX,
        }),
        'coupon test-beginner-heels-workshop-10',
      ],
      [
        'createPromo for another coupon',
        () => ({
          kind: 'createPromo',
          couponId: 'test-beginner-heels-workshop-10',
          maxRedemptions: 1,
          expiresAt: 1,
          workshop: PREFIX,
        }),
        'promotion code of test-beginner-heels-workshop-10',
      ],
    ];
    it.each(cases)('%s', (_name, make, reason) => {
      const gated = scratchOnly([make(new FakeStripe())], PREFIX);
      expect(gated.allowed).toEqual([]);
      expect(gated.dropped).toEqual([]);
      expect(gated.refused).toHaveLength(1);
      expect(gated.refused[0]?.reason).toContain(reason);
    });

    it("allows the same actions when they are the scratch workshop's own", () => {
      const own: Action[] = [
        {
          kind: 'createLink',
          tier: 'standard',
          priceId: null,
          priceLookupKey: PREFIX,
          limit: 2,
          settings: settings(PREFIX),
        },
        {
          kind: 'createPrice',
          productId: `workshop-${PREFIX}`,
          amount: 1,
          currency: 'usd',
          lookupKey: PREFIX,
          transferLookupKey: false,
        },
        {
          kind: 'createCoupon',
          id: `test-${PREFIX}-10`,
          productId: `workshop-${PREFIX}`,
          maxRedemptions: 1,
          workshop: PREFIX,
        },
      ];
      const gated = scratchOnly(own, PREFIX);
      expect(gated.allowed).toEqual(own);
      expect(gated.refused).toEqual([]);
    });
  });

  it('applies nothing in a round that holds a refusal, though the round also holds scratch writes', async () => {
    const fake = await realFake();
    const realProduct = first(fake.state.products.values());
    const base = scratchDesired();
    const aimed = {
      ...base,
      product: { id: realProduct.id, name: realProduct.name },
    };
    const seen = await observe(fake, aimed);
    const gated = scratchOnly(plan(aimed, seen), PREFIX, seen.links);
    expect(gated.allowed.map((a) => a.kind)).toContain('createLink');
    expect(gated.refused.map((r) => r.action.kind)).toContain('createPrice');
    expect(gated.refused.map((r) => r.action.kind)).not.toContain(
      'updateProduct',
    );
    const writes = fake.writeCalls;
    const result = await syncScratch(fake, aimed, PREFIX);
    expect(result.refused.map((r) => r.action.kind)).toContain('createPrice');
    expect(result.applied).toBe(0);
    expect(fake.writeCalls).toBe(writes);
  });

  it('refuses a prefix that is not the scratch prefix', () => {
    expect(() => scratchOnly([], 'beginner')).toThrow();
  });
});

describe('archiveScratch against the fake', () => {
  const realOf = (fake: FakeStripe): RealIds => ({
    slug: workshopInput.slug,
    lookupKey: workshopInput.stripeLookupKey,
    productId: `workshop-${workshopInput.slug}`,
    priceIds: [...fake.state.prices.values()].map((p) => p.id),
    linkIds: [...fake.state.links.values()].map((l) => l.id),
  });

  const recordedOf = (fake: FakeStripe, run: string) => ({
    productIds: [`workshop-${SCRATCH_PREFIX}${run}`],
    priceIds: [...fake.state.prices.values()]
      .filter((p) => p.productId === `workshop-${SCRATCH_PREFIX}${run}`)
      .map((p) => p.id),
    linkIds: [...fake.state.links.values()]
      .filter((l) => l.metadata.workshop === `${SCRATCH_PREFIX}${run}`)
      .map((l) => l.id),
  });

  async function withScratch() {
    const fake = new FakeStripe();
    await sync(fake, desiredFrom(workshopWith({}), SITE, BEFORE));
    const real = realOf(fake);
    await syncScratch(
      fake,
      desiredFrom(
        workshopSchema.parse(scratchWorkshop(workshopInput, 'abc1', 2)),
        SITE,
        BEFORE,
      ),
      `${SCRATCH_PREFIX}abc1`,
    );
    return { fake, real, recorded: recordedOf(fake, 'abc1') };
  }

  it('archives a crashed earlier run whose link was never made, found by its product id prefix', async () => {
    const { fake, real } = await withScratch();
    const orphanProduct = `workshop-${SCRATCH_PREFIX}crashed`;
    await fake.createProduct({ id: orphanProduct, name: 'orphan' });
    await fake.createPrice({
      productId: orphanProduct,
      amount: 100,
      currency: 'usd',
      lookupKey: `${SCRATCH_PREFIX}crashed`,
      transferLookupKey: false,
    });
    const archived = await archiveScratch(fake, SCRATCH_PREFIX, real);
    expect(fake.state.products.get(orphanProduct)?.active).toBe(false);
    expect(
      [...fake.state.prices.values()].filter(
        (p) => p.productId === orphanProduct && p.active,
      ),
    ).toEqual([]);
    expect(archived.stillActive).toEqual([]);
  });

  it('fails the self-check when a link this run made is missed by the search', async () => {
    const { fake, real, recorded } = await withScratch();
    const link = first(
      [...fake.state.links.values()].filter((l) =>
        l.metadata.workshop?.startsWith(SCRATCH_PREFIX),
      ),
    );
    link.metadata = { ...link.metadata, workshop: 'lost-its-label' };
    const archived = await archiveScratch(fake, SCRATCH_PREFIX, real, recorded);
    expect(link.active).toBe(true);
    expect(archived.stillActive).toEqual([link.id]);
    expect(
      step(
        'cleanup',
        { activeScratch: [] },
        { activeScratch: archived.stillActive },
      ).verdict,
    ).toBe('FAIL');
  });

  it('fails the self-check when a product this run made is missed by the search', async () => {
    const { fake, real, recorded } = await withScratch();
    const id = `workshop-${SCRATCH_PREFIX}abc1`;
    const product = first(
      [...fake.state.products.values()].filter((p) => p.id === id),
    );
    fake.state.products.delete(id);
    fake.state.products.set('prod_renamed', { ...product, id: 'prod_renamed' });
    const archived = await archiveScratch(fake, SCRATCH_PREFIX, real, {
      ...recorded,
      productIds: [...recorded.productIds, 'prod_renamed'],
    });
    expect(fake.state.products.get('prod_renamed')?.active).toBe(true);
    expect(archived.stillActive).toContain('prod_renamed');
  });

  it('fails the self-check for a recorded price it could not read back', async () => {
    const { fake, real, recorded } = await withScratch();
    const archived = await archiveScratch(fake, SCRATCH_PREFIX, real, {
      ...recorded,
      priceIds: [...recorded.priceIds, 'price_never_seen'],
    });
    expect(archived.stillActive).toEqual(['price_never_seen']);
  });

  it('archives scratch links, prices and products, of this run and an earlier one, and no real object', async () => {
    const fake = new FakeStripe();
    await sync(fake, desiredFrom(workshopWith({}), SITE, BEFORE));
    const real = realOf(fake);
    const realWas = JSON.stringify([
      [...fake.state.products.values()],
      [...fake.state.prices.values()],
      [...fake.state.links.values()],
    ]);
    for (const run of ['abc1', 'old9']) {
      await syncScratch(
        fake,
        desiredFrom(
          workshopSchema.parse(scratchWorkshop(workshopInput, run, 2)),
          SITE,
          BEFORE,
        ),
        `${SCRATCH_PREFIX}${run}`,
      );
    }
    const archived = await archiveScratch(
      fake,
      SCRATCH_PREFIX,
      real,
      recordedOf(fake, 'abc1'),
    );
    expect(archived.stillActive).toEqual([]);
    const kinds = archived.ops.map((o) => o.kind);
    expect(kinds.filter((k) => k === 'link')).toHaveLength(2);
    expect(kinds.filter((k) => k === 'price')).toHaveLength(2);
    expect(kinds.filter((k) => k === 'product')).toHaveLength(2);
    const scratchLinks = [...fake.state.links.values()].filter((l) =>
      l.metadata.workshop?.startsWith(SCRATCH_PREFIX),
    );
    expect(scratchLinks.every((l) => !l.active)).toBe(true);
    expect(
      [...fake.state.prices.values()]
        .filter((p) => p.lookupKey?.startsWith(SCRATCH_PREFIX))
        .every((p) => !p.active),
    ).toBe(true);
    expect(
      [...fake.state.products.values()]
        .filter((p) => p.id.startsWith(`workshop-${SCRATCH_PREFIX}`))
        .every((p) => !p.active),
    ).toBe(true);
    const realNow = JSON.stringify([
      [...fake.state.products.values()].filter((p) => real.productId === p.id),
      [...fake.state.prices.values()].filter((p) =>
        real.priceIds.includes(p.id),
      ),
      [...fake.state.links.values()].filter((l) => real.linkIds.includes(l.id)),
    ]);
    expect(realNow).toBe(realWas);
  });

  it('names a scratch price or product that stays active', () => {
    const plan = archivePlan({
      products: [{ id: 'workshop-capacity-proof-a', name: 'n', active: true }],
      prices: [
        { id: 'p1', productId: 'x', lookupKey: 'k', active: true },
        { id: 'p2', productId: 'x', lookupKey: 'k', active: false },
      ],
      links: [{ id: 'l1', metadata: {}, active: true }],
    });
    expect(plan.map((o) => `${o.kind}:${o.id}`)).toEqual([
      'link:l1',
      'price:p1',
      'product:workshop-capacity-proof-a',
    ]);
  });
});

describe('readReal against the fake', () => {
  async function realFake() {
    const fake = new FakeStripe();
    await sync(fake, desiredFrom(workshopWith(withTestBooking), SITE, BEFORE));
    const coupon = first(fake.state.coupons.values());
    const key = {
      lookupKey: workshopInput.stripeLookupKey,
      productId: `workshop-${workshopInput.slug}`,
      couponId: coupon.id,
    };
    return { fake, key, coupon };
  }
  const differs = async (
    fake: FakeStripe,
    key: Awaited<ReturnType<typeof realFake>>['key'],
    change: () => void,
  ) => {
    const was = await readReal(fake, key);
    change();
    return sameSnapshot(was, await readReal(fake, key));
  };

  it('reads the real product, prices, links, coupon and promotion code, and is stable', async () => {
    const { fake, key } = await realFake();
    const a = await readReal(fake, key);
    expect(realExists(a)).toEqual({ product: true, prices: true, links: true });
    expect(a.coupon?.id).toBe(key.couponId);
    expect(a.promos.length).toBeGreaterThan(0);
    expect(sameSnapshot(a, await readReal(fake, key)).same).toBe(true);
  });

  it('sees the real lookup key moved onto a price of another product', async () => {
    const { fake, key } = await realFake();
    fake.state.prices.set('price_stray', {
      id: 'price_stray',
      productId: 'prod_other',
      amount: 1,
      currency: 'usd',
      lookupKey: 'unrelated',
      active: true,
    });
    const result = await differs(fake, key, () => {
      const stray = fake.state.prices.get('price_stray');
      if (stray !== undefined) stray.lookupKey = key.lookupKey;
    });
    expect(result.same).toBe(false);
    expect(result.differences.join()).toContain('price_stray');
  });

  it('sees the early lookup key moved onto a price of another product', async () => {
    const { fake, key } = await realFake();
    fake.state.prices.set('price_stray', {
      id: 'price_stray',
      productId: 'prod_other',
      amount: 1,
      currency: 'usd',
      lookupKey: 'unrelated',
      active: true,
    });
    const result = await differs(fake, key, () => {
      const stray = fake.state.prices.get('price_stray');
      if (stray !== undefined) stray.lookupKey = `${key.lookupKey}-early`;
    });
    expect(result.same).toBe(false);
  });

  it('sees a change to an inactive promotion code of the real coupon', async () => {
    const { fake, key } = await realFake();
    const promo = first(fake.state.promos.values());
    promo.active = false;
    const result = await differs(fake, key, () => {
      promo.timesRedeemed += 1;
    });
    expect(result.same).toBe(false);
    expect(result.differences.join()).toContain(promo.id);
  });

  it('sees a price of the real product that holds no lookup key', async () => {
    const { fake, key } = await realFake();
    fake.state.prices.set('price_keyless', {
      id: 'price_keyless',
      productId: key.productId,
      amount: 1,
      currency: 'usd',
      lookupKey: null,
      active: true,
    });
    const result = await differs(fake, key, () => {
      const keyless = fake.state.prices.get('price_keyless');
      if (keyless !== undefined) keyless.active = false;
    });
    expect(result.same).toBe(false);
  });

  it('sees an active promotion code of another coupon switched off', async () => {
    const { fake, key } = await realFake();
    fake.state.promos.set('promo_foreign', {
      id: 'promo_foreign',
      active: true,
      couponId: 'someone-elses-coupon',
      couponManaged: false,
      expiresAt: null,
      maxRedemptions: null,
      timesRedeemed: 0,
      workshop: null,
    });
    const result = await differs(fake, key, () => {
      const foreign = fake.state.promos.get('promo_foreign');
      if (foreign !== undefined) foreign.active = false;
    });
    expect(result.same).toBe(false);
    expect(result.differences.join()).toContain('promo_foreign');
  });

  it('sees a real price archived and a real link closed', async () => {
    const { fake, key } = await realFake();
    const price = first(fake.state.prices.values());
    expect(
      (await differs(fake, key, () => void (price.active = false))).same,
    ).toBe(false);
    const link = first(fake.state.links.values());
    expect(
      (await differs(fake, key, () => void (link.active = false))).same,
    ).toBe(false);
  });
});

describe('verdictOf', () => {
  const passing: Step[] = REQUIRED_STEPS.map((id) => step(id, true, true));

  it('passes when every required step passes', () => {
    expect(verdictOf(passing)).toBe('PASS');
  });

  it('fails when any step fails', () => {
    const failed = [
      ...passing.slice(1),
      step(passing[0]?.id ?? '', true, false),
    ];
    expect(verdictOf(failed)).toBe('FAIL');
  });

  it('fails when a required step never ran', () => {
    expect(verdictOf(passing.slice(1))).toBe('FAIL');
    expect(verdictOf([])).toBe('FAIL');
  });

  it('derives a step verdict from expected and observed', () => {
    expect(step('a', { n: 2 }, { n: 2 }).verdict).toBe('PASS');
    expect(step('a', { n: 2 }, { n: 3 }).verdict).toBe('FAIL');
  });
});
