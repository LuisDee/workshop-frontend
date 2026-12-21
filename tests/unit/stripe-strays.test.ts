import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { run } from '../../src/stripe/cli';
import { FakeStripe } from '../../src/stripe/fake';
import { BEFORE, siteFileWith, workshopInput } from './stripe-support';

const workshopsDir = mkdtempSync(path.join(tmpdir(), 'workshops-'));
writeFileSync(
  path.join(workshopsDir, 'one.json'),
  JSON.stringify(workshopInput),
);
const siteFile = siteFileWith({
  sandboxUrl: 'https://sandbox.workers.example',
});
const env = {
  STRIPE_SECRET_KEY: ['rk', 'test', 'SECRETSECRET1234567890'].join('_'),
};

const SECRET_NAME = 'Secret Customer Name Product';

function seeded() {
  const fake = new FakeStripe();
  const { state } = fake;
  state.products.set('prod_stray', {
    id: 'prod_stray',
    name: SECRET_NAME,
    active: true,
  });
  state.products.set('prod_old', {
    id: 'prod_old',
    name: 'Old',
    active: false,
  });
  state.prices.set('price_stray', {
    id: 'price_stray',
    productId: 'prod_stray',
    amount: 100,
    currency: 'USD',
    lookupKey: null,
    active: true,
  });
  state.prices.set('price_old', {
    id: 'price_old',
    productId: 'prod_old',
    amount: 100,
    currency: 'USD',
    lookupKey: null,
    active: false,
  });
  state.promos.set('promo_stray', {
    id: 'promo_stray',
    code: 'SECRETCODE',
    active: true,
    couponId: 'coupon_stray',
    expiresAt: null,
    workshop: null,
  });
  state.coupons.set('coupon_stray', { id: 'coupon_stray' });
  return fake;
}

async function go(fake: FakeStripe, argv: string[]) {
  const lines: string[] = [];
  let made = 0;
  const result = await run({
    argv,
    env,
    workshopsDir,
    siteFile,
    now: BEFORE,
    createGateway: () => {
      made += 1;
      return fake;
    },
    out: (line) => lines.push(line),
  });
  return { lines, text: lines.join('\n'), made, result };
}

async function addStrayLink(fake: FakeStripe) {
  const price = [...fake.state.prices.values()].find(
    (p) => p.id === 'price_stray',
  );
  if (price === undefined) throw new Error('no price');
  const { id } = await fake.createLink({
    priceId: 'price_stray',
    limit: 1,
    redirectUrl: 'https://x.example',
    inactiveMessage: 'm',
    allowPromotionCodes: false,
    automaticTax: false,
    termsRequired: false,
    paymentMethodTypes: ['card'],
    metadata: {},
    nameRequired: true,
    customerCreation: 'always',
    paymentMetadata: {},
    customFields: [],
  });
  fake.writeCalls = 0;
  return id;
}

describe('stripe:sync --archive-strays', () => {
  it('archives a stray of each kind and leaves ours and the inactive alone', async () => {
    const fake = seeded();
    const linkId = await addStrayLink(fake);
    await go(fake, ['--apply']);
    const ours = {
      products: [...fake.state.products.values()]
        .filter((p) => p.id.startsWith('workshop-'))
        .map((p) => [p.id, p.active]),
      links: [...fake.state.links.values()]
        .filter((l) => l.id !== linkId)
        .map((l) => [l.id, l.active]),
      prices: [...fake.state.prices.values()]
        .filter((p) => p.productId.startsWith('workshop-'))
        .map((p) => [p.id, p.active]),
    };
    expect(ours.products.length).toBeGreaterThan(0);
    const { text } = await go(fake, ['--apply', '--archive-strays']);
    expect(text).toContain('stray promotion code promo_stray archived');
    expect(text).toContain(`stray payment link ${linkId} archived`);
    expect(text).toContain('stray price price_stray archived');
    expect(text).toContain('stray product prod_stray archived');
    expect(text).toContain('strays archived: 4');
    expect(fake.state.promos.get('promo_stray')?.active).toBe(false);
    expect(fake.state.links.get(linkId)?.active).toBe(false);
    expect(fake.state.prices.get('price_stray')?.active).toBe(false);
    expect(fake.state.products.get('prod_stray')?.active).toBe(false);
    expect(
      [...fake.state.products.values()]
        .filter((p) => p.id.startsWith('workshop-'))
        .map((p) => [p.id, p.active]),
    ).toEqual(ours.products);
    expect(
      [...fake.state.links.values()]
        .filter((l) => l.id !== linkId)
        .map((l) => [l.id, l.active]),
    ).toEqual(ours.links);
    expect(
      [...fake.state.prices.values()]
        .filter((p) => p.productId.startsWith('workshop-'))
        .map((p) => [p.id, p.active]),
    ).toEqual(ours.prices);
    expect(text).not.toContain('prod_old');
    expect(text).not.toContain('price_old');
  });

  it('lists a coupon, says Stripe cannot archive it, and leaves it', async () => {
    const fake = seeded();
    const { text } = await go(fake, ['--apply', '--archive-strays']);
    expect(text).toContain(
      'stray coupon coupon_stray left in place (Stripe cannot archive a coupon)',
    );
    expect(fake.state.coupons.has('coupon_stray')).toBe(true);
  });

  it('prints ids only, never a name or a code', async () => {
    const { text } = await go(seeded(), ['--apply', '--archive-strays']);
    expect(text).not.toContain(SECRET_NAME);
    expect(text).not.toContain('SECRETCODE');
  });

  it('never calls a delete on the gateway', async () => {
    const fake = seeded();
    await go(fake, ['--apply', '--archive-strays']);
    expect(fake.calls.length).toBeGreaterThan(0);
    expect(fake.calls.some((c) => /^(delete|remove)/i.test(c))).toBe(false);
    expect(fake.calls).toContain('setProductActive');
  });

  it('a second run makes no write', async () => {
    const fake = seeded();
    await go(fake, ['--apply', '--archive-strays']);
    const second = await go(fake, ['--apply', '--archive-strays']);
    expect(second.result.writeCalls).toBe(0);
    expect(second.text).toContain('strays archived: 0');
  });

  it('keeps an object of ours that only has a different name', async () => {
    const fake = new FakeStripe();
    await go(fake, ['--apply']);
    for (const product of fake.state.products.values()) {
      product.name = 'Renamed on the Dashboard';
    }
    const active = () =>
      [
        ...fake.state.products.values(),
        ...fake.state.links.values(),
        ...fake.state.prices.values(),
      ].map((o) => o.active);
    const before = active();
    const { text } = await go(fake, ['--apply', '--archive-strays']);
    expect(text).toContain('strays archived: 0');
    expect(active()).toEqual(before);
  });

  it('is refused without --apply, before any gateway exists', async () => {
    const fake = seeded();
    let made = 0;
    await expect(
      run({
        argv: ['--archive-strays'],
        env,
        workshopsDir,
        siteFile,
        now: BEFORE,
        createGateway: () => {
          made += 1;
          return fake;
        },
        out: () => undefined,
      }),
    ).rejects.toThrow('--archive-strays only works with --apply');
    expect(made).toBe(0);
    expect(fake.calls).toEqual([]);
  });
});
