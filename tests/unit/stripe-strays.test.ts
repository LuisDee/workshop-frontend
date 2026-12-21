import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { run } from '../../src/stripe/cli';
import { WORKSHOP_METADATA_KEY } from '../../src/stripe/desired';
import { FakeStripe } from '../../src/stripe/fake';
import { archiveStrays } from '../../src/stripe/strays';
import type { ObservedLink } from '../../src/stripe/model';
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

const COPY_NAME = 'beginner  HEELS workshop';

function seeded() {
  const fake = new FakeStripe();
  const { state } = fake;
  const price = (id: string, productId: string, active = true) =>
    state.prices.set(id, {
      id,
      productId,
      amount: 100,
      currency: 'USD',
      lookupKey: null,
      active,
    });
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
  state.products.set('prod_copy', {
    id: 'prod_copy',
    name: COPY_NAME,
    active: true,
  });
  price('price_stray', 'prod_stray');
  price('price_old', 'prod_old', false);
  price('price_copy', 'prod_copy');
  state.promos.set('promo_stray', {
    id: 'promo_stray',
    active: true,
    couponId: 'coupon_stray',
    expiresAt: null,
    maxRedemptions: null,
    timesRedeemed: 0,
    workshop: null,
  });
  state.coupons.set('coupon_stray', {
    id: 'coupon_stray',
    percentOff: 10,
    appliesToProducts: [],
    maxRedemptions: null,
    timesRedeemed: 0,
    valid: true,
    managed: false,
    workshop: null,
  });
  return fake;
}

async function go(fake: FakeStripe, argv: string[]) {
  const lines: string[] = [];
  const writesAtLine: number[] = [];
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
    out: (line) => {
      lines.push(line);
      writesAtLine.push(fake.writeCalls);
    },
  });
  return { lines, writesAtLine, text: lines.join('\n'), made, result };
}

async function addLink(fake: FakeStripe, priceId: string) {
  const { id } = await fake.createLink({
    priceId,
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

function mutateLink(
  fake: FakeStripe,
  id: string,
  change: (link: ObservedLink) => void,
) {
  for (const link of fake.state.links.values()) {
    if (link.id === id) change(link);
  }
}

function ourState(fake: FakeStripe) {
  return {
    products: [...fake.state.products.values()]
      .filter((p) => p.id.startsWith('workshop-'))
      .map((p) => [p.id, p.active]),
    prices: [...fake.state.prices.values()]
      .filter((p) => p.productId.startsWith('workshop-'))
      .map((p) => [p.id, p.active]),
    links: [...fake.state.links.values()]
      .filter((l) => WORKSHOP_METADATA_KEY in l.metadata)
      .map((l) => [l.id, l.active]),
  };
}

describe('stripe:sync --archive-strays', () => {
  it('archives an active copy of our product by name, with its price and link, and nothing else', async () => {
    const fake = seeded();
    const copyLink = await addLink(fake, 'price_copy');
    const unrelatedLink = await addLink(fake, 'price_stray');
    await go(fake, ['--apply']);
    const ours = ourState(fake);
    expect(ours.products.length).toBeGreaterThan(0);
    const { text } = await go(fake, ['--apply', '--archive-strays']);
    for (const line of [
      'archived: prod_copy product',
      'archived: price_copy price',
      `archived: ${copyLink} link`,
      'strays archived: 3',
    ]) {
      expect(text).toContain(line);
    }
    expect(fake.state.products.get('prod_copy')?.active).toBe(false);
    expect(fake.state.prices.get('price_copy')?.active).toBe(false);
    expect(fake.state.links.get(copyLink)?.active).toBe(false);
    expect(fake.state.products.get('prod_stray')?.active).toBe(true);
    expect(fake.state.prices.get('price_stray')?.active).toBe(true);
    expect(fake.state.links.get(unrelatedLink)?.active).toBe(true);
    expect(fake.state.coupons.has('coupon_stray')).toBe(true);
    expect(ourState(fake)).toEqual(ours);
  });

  it('leaves an unrelated product, price, link, promotion code and coupon alone and says so', async () => {
    const fake = seeded();
    const unrelatedLink = await addLink(fake, 'price_stray');
    const { text } = await go(fake, ['--apply', '--archive-strays']);
    for (const line of [
      'left alone: prod_stray product',
      'left alone: price_stray price',
      `left alone: ${unrelatedLink} link`,
      'left alone: coupon_stray coupon',
    ]) {
      expect(text).toContain(line);
    }
    expect(text).not.toContain('left alone: prod_old');
    expect(text).not.toContain('left alone: price_old');
    expect(text).not.toContain('left alone: prod_copy');
  });

  it('leaves an active promotion code alone: the strays step never writes one', async () => {
    const fake = seeded();
    const lines: string[] = [];
    await archiveStrays(fake, [COPY_NAME], (line) => lines.push(line));
    expect(lines).toContain('left alone: promo_stray promo');
    expect(fake.state.promos.get('promo_stray')?.active).toBe(true);
    expect(fake.calls).not.toContain('setPromoActive');
    expect(fake.calls).not.toContain('deactivatePromoCode');
  });

  it('archives nothing when no name matches', async () => {
    const fake = seeded();
    fake.state.products.delete('prod_copy');
    fake.state.prices.delete('price_copy');
    await addLink(fake, 'price_stray');
    const { text } = await go(fake, ['--apply', '--archive-strays']);
    expect(text).toContain('strays archived: 0');
    expect(text).not.toContain('will archive');
    expect(fake.calls).not.toContain('setProductActive');
    expect(fake.calls).not.toContain('setPriceActive');
    expect(fake.state.products.get('prod_stray')?.active).toBe(true);
    expect(fake.state.prices.get('price_stray')?.active).toBe(true);
  });

  it('leaves a link alone unless every line item is a price of a copy', async () => {
    const fake = seeded();
    const mixed = await addLink(fake, 'price_copy');
    for (const link of fake.state.links.values()) {
      link.otherPriceIds = ['price_stray'];
    }
    const { text } = await go(fake, ['--apply', '--archive-strays']);
    expect(text).toContain(`left alone: ${mixed} link`);
    expect(text).not.toContain(`archived: ${mixed}`);
    expect(fake.state.links.get(mixed)?.active).toBe(true);
  });

  it('keeps both prices, the copied product and the link of a mixed link', async () => {
    const fake = seeded();
    const mixed = await addLink(fake, 'price_copy');
    for (const link of fake.state.links.values()) {
      link.otherPriceIds = ['price_stray'];
    }
    const { text } = await go(fake, ['--apply', '--archive-strays']);
    for (const line of [
      'left alone: price_copy price',
      'left alone: price_stray price',
      'left alone: prod_copy product',
      `left alone: ${mixed} link`,
      'strays archived: 0',
    ]) {
      expect(text).toContain(line);
    }
    expect(fake.state.prices.get('price_copy')?.active).toBe(true);
    expect(fake.state.prices.get('price_stray')?.active).toBe(true);
    expect(fake.state.products.get('prod_copy')?.active).toBe(true);
    expect(fake.state.links.get(mixed)?.active).toBe(true);
  });

  it('keeps a copied price that a left-alone link uses as its main price', async () => {
    const fake = seeded();
    const other = await addLink(fake, 'price_stray');
    for (const link of fake.state.links.values()) {
      link.otherPriceIds = ['price_copy'];
    }
    const { text } = await go(fake, ['--apply', '--archive-strays']);
    expect(text).toContain('left alone: price_copy price');
    expect(text).toContain('left alone: prod_copy product');
    expect(fake.state.prices.get('price_copy')?.active).toBe(true);
    expect(fake.state.products.get('prod_copy')?.active).toBe(true);
    expect(fake.state.links.get(other)?.active).toBe(true);
  });

  it('keeps a copied price that one of our own links uses', async () => {
    const fake = seeded();
    const ours = await addLink(fake, 'price_copy');
    mutateLink(fake, ours, (l) => {
      l.metadata = { [WORKSHOP_METADATA_KEY]: 'x' };
    });
    const { text } = await go(fake, ['--apply', '--archive-strays']);
    expect(text).toContain('left alone: price_copy price');
    expect(fake.state.prices.get('price_copy')?.active).toBe(true);
    expect(fake.state.products.get('prod_copy')?.active).toBe(true);
    expect(fake.state.links.get(ours)?.active).toBe(true);
  });

  it('archives a link only when every price it uses is archived, to a fixed point', async () => {
    const fake = seeded();
    fake.state.prices.set('price_copy2', {
      id: 'price_copy2',
      productId: 'prod_copy',
      amount: 200,
      currency: 'USD',
      lookupKey: null,
      active: true,
    });
    const onlyFirst = await addLink(fake, 'price_copy');
    const both = await addLink(fake, 'price_copy');
    const keeper = await addLink(fake, 'price_stray');
    for (const id of [both, keeper]) {
      mutateLink(fake, id, (l) => {
        l.otherPriceIds = ['price_copy2'];
      });
    }
    const { text } = await go(fake, ['--apply', '--archive-strays']);
    expect(text).toContain('left alone: price_copy2 price');
    expect(text).toContain(`left alone: ${both} link`);
    expect(text).toContain('left alone: price_copy price');
    expect(text).toContain(`left alone: ${onlyFirst} link`);
    expect(text).toContain('left alone: prod_copy product');
    expect(text).toContain('strays archived: 0');
    expect(fake.state.links.get(onlyFirst)?.active).toBe(true);
  });

  it('prints the whole will-archive list before the first archive write', async () => {
    const fake = seeded();
    await addLink(fake, 'price_copy');
    const { lines, writesAtLine } = await go(fake, [
      '--apply',
      '--archive-strays',
    ]);
    const will = lines.flatMap((l, i) =>
      l.startsWith('will archive: ') ? [i] : [],
    );
    const done = lines.flatMap((l, i) =>
      l.startsWith('archived: ') ? [i] : [],
    );
    expect(will.length).toBe(3);
    expect(done.length).toBe(3);
    expect(Math.max(...will)).toBeLessThan(Math.min(...done));
    const atWill = new Set(will.map((i) => writesAtLine[i]));
    expect(atWill.size).toBe(1);
    expect(writesAtLine[Math.min(...done)]).toBeGreaterThan(
      [...atWill][0] ?? 0,
    );
    expect(lines).toContain('will archive: prod_copy product');
    expect(lines).toContain('will archive: price_copy price');
  });

  it('matches our name ignoring case and every space', async () => {
    const fake = seeded();
    fake.state.products.set('prod_copy', {
      id: 'prod_copy',
      name: ' beginnerheelsWORKSHOP\t',
      active: true,
    });
    const { text } = await go(fake, ['--apply', '--archive-strays']);
    expect(text).toContain('archived: prod_copy product');
  });

  it('prints ids only, never a name', async () => {
    const { text } = await go(seeded(), ['--apply', '--archive-strays']);
    expect(text).not.toContain(SECRET_NAME);
    expect(text).not.toContain(COPY_NAME);
  });

  it('never calls a delete or a promotion-code write on the gateway', async () => {
    const fake = seeded();
    await go(fake, ['--apply', '--archive-strays']);
    expect(fake.calls.some((c) => /^(delete|remove)/i.test(c))).toBe(false);
    expect(fake.calls).toContain('setProductActive');
    expect(fake.calls).not.toContain('deactivatePromoCode');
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
