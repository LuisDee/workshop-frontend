import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  REQUIRED_STEPS,
  SCRATCH_PREFIX,
  canonical,
  cleanupScope,
  refuseKey,
  sameSnapshot,
  scratchWorkshop,
  snapshotReal,
  step,
  verdictOf,
  type Objects,
  type RealIds,
  type Step,
} from '../../src/capacity/proof';
import { workshopSchema } from '../../src/lib/content-schema';
import type {
  ObservedLink,
  ObservedPrice,
  ObservedProduct,
} from '../../src/stripe/model';
import { fakeKey } from './fake-keys';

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
    expect(verdict).toMatchObject({
      ok: false,
      message: expect.stringMatching(/production/) as string,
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
  const product: ObservedProduct = {
    id: REAL.productId,
    name: 'x',
    active: true,
  };
  const price = (id: string, active = true): ObservedPrice => ({
    id,
    productId: REAL.productId,
    amount: 100,
    currency: 'usd',
    lookupKey: REAL.lookupKey,
    active,
  });
  const link = (id: string, over: Partial<ObservedLink> = {}): ObservedLink =>
    ({
      id,
      active: true,
      limit: 55,
      count: 3,
      metadata: { workshop: REAL.lookupKey },
      ...over,
    }) as ObservedLink;
  const observed = {
    product,
    prices: [price('price_real_std')],
    links: [link('plink_real_std')],
  };
  const before = snapshotReal(REAL, observed);

  it('reads the real workshop only, not a scratch one', () => {
    const withScratch = snapshotReal(REAL, {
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
    const again = snapshotReal(REAL, {
      ...observed,
      links: [link('plink_b'), link('plink_a')].reverse(),
    });
    const other = snapshotReal(REAL, {
      ...observed,
      links: [link('plink_a'), link('plink_b')],
    });
    expect(sameSnapshot(again, other).same).toBe(true);
  });

  it.each([
    [
      'link deactivated',
      { links: [link('plink_real_std', { active: false })] },
    ],
    ['link count up', { links: [link('plink_real_std', { count: 4 })] }],
    ['link limit down', { links: [link('plink_real_std', { limit: 54 })] }],
    ['link added', { links: [link('plink_real_std'), link('plink_new')] }],
    ['link removed', { links: [] }],
    ['price archived', { prices: [price('price_real_std', false)] }],
    ['price added', { prices: [price('price_real_std'), price('price_new')] }],
    ['product archived', { product: { ...product, active: false } }],
    ['product gone', { product: undefined }],
  ])('fails when %s', (_name, change) => {
    const after = snapshotReal(REAL, { ...observed, ...change });
    const result = sameSnapshot(before, after);
    expect(result.same).toBe(false);
    expect(result.differences.length).toBeGreaterThan(0);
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
