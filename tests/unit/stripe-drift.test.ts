import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { run } from '../../src/stripe/cli';
import { driftOf } from '../../src/stripe/drift';
import { FakeStripe } from '../../src/stripe/fake';
import { readOnly } from '../../src/stripe/gateway';
import { observe } from '../../src/stripe/apply';
import {
  planFor,
  SITE,
  siteFileWith,
  desired,
  sync,
  workshopInput,
} from './stripe-support';

const workshopsDir = mkdtempSync(path.join(tmpdir(), 'drift-workshops-'));
writeFileSync(
  path.join(workshopsDir, 'one.json'),
  JSON.stringify(workshopInput),
);

const key = ['rk', 'test', 'DRIFTSECRET1234567890'].join('_');
const env = { STRIPE_SECRET_KEY: key };

async function cli(argv: string[], fake: FakeStripe) {
  const lines: string[] = [];
  const result = await run({
    argv: [...argv, '--site-url', SITE],
    env,
    workshopsDir,
    siteFile: siteFileWith({}),
    createGateway: () => fake,
    out: (line) => lines.push(line),
  });
  return { lines, text: lines.join('\n'), ...result };
}

async function synced() {
  const fake = new FakeStripe();
  await sync(fake);
  return fake;
}

const only = <T>(items: Iterable<T>): T => {
  const [first, ...rest] = items;
  if (first === undefined || rest.length > 0) throw new Error('expected one');
  return first;
};

const theLink = (fake: FakeStripe) => only(fake.state.links.values());
const thePrice = (fake: FakeStripe) => only(fake.state.prices.values());
const theCoupon = (fake: FakeStripe) => only(fake.state.coupons.values());
const thePromo = (fake: FakeStripe) => only(fake.state.promos.values());
const theProduct = (fake: FakeStripe) => only(fake.state.products.values());

const cases: [string, (fake: FakeStripe) => void, RegExp][] = [
  [
    'product name',
    (f) => (theProduct(f).name = 'Renamed in the dashboard'),
    /product workshop-\S+ name file=Beginner Heels Workshop stripe=Renamed in the dashboard/,
  ],
  [
    'product active',
    (f) => (theProduct(f).active = false),
    /product workshop-\S+ active file=true stripe=false/,
  ],
  [
    'price amount',
    (f) => (thePrice(f).amount = 9900),
    /price price_\d+ amount file=6500 stripe=9900/,
  ],
  [
    'price currency',
    (f) => (thePrice(f).currency = 'eur'),
    /price price_\d+ currency file=usd stripe=eur/,
  ],
  [
    'price active',
    (f) => (thePrice(f).active = false),
    /price price_\d+ active file=true stripe=false/,
  ],
  [
    'link limit',
    (f) => (theLink(f).limit = 500),
    /link plink_\d+ limit file=50 stripe=500/,
  ],
  [
    'link quantity',
    (f) => (theLink(f).quantity = 3),
    /link plink_\d+ quantity file=1 stripe=3/,
  ],
  [
    'link adjustable quantity',
    (f) => (theLink(f).adjustableQuantityEnabled = true),
    /link plink_\d+ adjustable_quantity file=false stripe=true/,
  ],
  [
    'link success url',
    (f) => (theLink(f).redirectUrl = 'https://elsewhere.example/'),
    /link plink_\d+ success_url file=https:\/\/workshop\.example\/thanks\/\S+ stripe=https:\/\/elsewhere\.example\//,
  ],
  [
    'link inactive message',
    (f) => (theLink(f).inactiveMessage = 'Come back later'),
    /link plink_\d+ inactive_message file=Sorry, Beginner Heels Workshop is sold out\. stripe=Come back later/,
  ],
  [
    'link automatic tax',
    (f) => (theLink(f).automaticTax = true),
    /link plink_\d+ automatic_tax file=false stripe=true/,
  ],
  [
    'link active',
    (f) => (theLink(f).active = false),
    /link plink_\d+ active file=true stripe=false/,
  ],
  [
    'link allow promotion codes',
    (f) => (theLink(f).allowPromotionCodes = false),
    /link plink_\d+ allow_promotion_codes file=true stripe=false/,
  ],
  [
    'link waiver switched off',
    (f) => (theLink(f).termsRequired = false),
    /link plink_\d+ consent_collection\.terms_of_service \(link will be replaced\) file=required stripe=none/,
  ],
  [
    'link payment methods read back as the account default',
    (f) => (theLink(f).paymentMethodTypes = null),
    /link plink_\d+ payment_method_types file=card,cashapp stripe=account default/,
  ],
  [
    'link payment methods with WeChat Pay added',
    (f) => (theLink(f).paymentMethodTypes = ['card', 'cashapp', 'wechat_pay']),
    /link plink_\d+ payment_method_types file=card,cashapp stripe=card,cashapp,wechat_pay/,
  ],
  [
    'coupon amount',
    (f) => (theCoupon(f).amountOff = 900),
    /coupon \S+ amount_off file=1500 stripe=900/,
  ],
  [
    'coupon redeem_by',
    (f) => (theCoupon(f).redeemBy = 1700000000),
    /coupon \S+ redeem_by file=1798790399 stripe=1700000000/,
  ],
  [
    'promotion code inactive',
    (f) => (thePromo(f).active = false),
    /promo_code EARLY20270123 active file=true stripe=none active/,
  ],
  [
    'promotion code expiry',
    (f) => (thePromo(f).expiresAt = 1700000000),
    /promo_code EARLY20270123 expires_at file=1798790399 stripe=1700000000/,
  ],
];

describe('stripe:verify on one hand edit', () => {
  it.each(cases)(
    'names the %s, and sync --apply puts it back',
    async (_name, edit, line) => {
      const fake = await synced();
      expect((await cli(['--check'], fake)).drifted).toBe(0);
      edit(fake);

      const found = await cli(['--check'], fake);
      expect(found.drifted).toBeGreaterThan(0);
      expect(found.text).toMatch(line);

      await cli(['--apply'], fake);
      const after = await cli(['--check'], fake);
      expect(after.drifted).toBe(0);
      expect(after.text).toContain('in sync');
      expect(after.lines.filter((l) => /file=.*stripe=/.test(l))).toEqual([]);
    },
  );

  it('replaces a coupon whose terms were changed, taking its promotion code with it', async () => {
    const fake = await synced();
    theCoupon(fake).amountOff = 900;
    await cli(['--apply'], fake);
    expect(theCoupon(fake).amountOff).toBe(1500);
    const active = [...fake.state.promos.values()].filter((p) => p.active);
    expect(active).toHaveLength(1);
    expect(active[0]?.code).toBe('EARLY20270123');
    expect(fake.calls.filter((c) => c === 'deleteCoupon')).toHaveLength(1);
  });

  it('reports a sold-out link as in sync', async () => {
    const fake = await synced();
    fake.sell(theLink(fake).id, 50);
    const found = await cli(['--check'], fake);
    expect(found.drifted).toBe(0);
    expect(found.text).toContain('in sync');
  });

  it('reports a link closed by hand while places are left, and apply reopens it with its sales kept', async () => {
    const fake = await synced();
    fake.sell(theLink(fake).id, 10);
    theLink(fake).active = false;
    const found = await cli(['--check'], fake);
    expect(found.text).toMatch(/link plink_\d+ active file=true stripe=false/);
    await cli(['--apply'], fake);
    expect(theLink(fake).active).toBe(true);
    expect(theLink(fake).count).toBe(10);
  });
});

describe('stripe:verify as a read-only run', () => {
  it('makes no write call on a drifted account', async () => {
    const fake = await synced();
    theLink(fake).limit = 500;
    thePrice(fake).active = false;
    const before = fake.writeCalls;
    const found = await cli(['--check'], fake);
    expect(found.drifted).toBeGreaterThan(0);
    expect(found.writeCalls).toBe(0);
    expect(fake.writeCalls).toBe(before);
  });

  it('refuses another account after one read and nothing else', async () => {
    const fake = new FakeStripe('acct_someoneelse');
    await expect(cli(['--check'], fake)).rejects.toThrow(
      /acct_someoneelse.*pinned to acct_1UlmcvDGJ9tJxXeB/,
    );
    expect(fake.calls).toEqual(['account']);
  });

  it('never prints the key', async () => {
    const fake = await synced();
    theLink(fake).limit = 500;
    const { text } = await cli(['--check'], fake);
    expect(text).not.toContain(key);
    expect(text).not.toContain('DRIFTSECRET');
  });

  it('prints no buy link and no write count', async () => {
    const { text } = await cli(['--check'], await synced());
    expect(text).not.toContain('buy link');
    expect(text).not.toContain('write calls');
  });

  it('refuses --check together with --apply before any gateway exists', async () => {
    const fake = new FakeStripe();
    await expect(cli(['--check', '--apply'], fake)).rejects.toThrow(
      /--check and --apply cannot be used together/,
    );
    expect(fake.calls).toEqual([]);
  });

  it('reports an empty account as missing objects', async () => {
    const { text, drifted } = await cli(['--check'], new FakeStripe());
    expect(drifted).toBeGreaterThan(0);
    expect(text).toMatch(/product workshop-\S+ exists file=yes stripe=missing/);
    expect(text).toMatch(/coupon \S+ exists file=yes stripe=missing/);
  });

  it('gives the other modes a drifted count of zero', async () => {
    const fake = new FakeStripe();
    expect((await cli([], fake)).drifted).toBe(0);
    expect((await cli(['--apply'], fake)).drifted).toBe(0);
  });

  it('never shows a plan it cannot explain as in sync', async () => {
    const fake = await synced();
    const observed = await observe(readOnly(fake), desired);
    const lines = driftOf(
      [{ kind: 'deleteCoupon', id: 'c' }],
      observed,
      desired,
    );
    expect(lines).toHaveLength(1);
    expect(lines[0]?.field).toBe('plan');
  });
});

describe('what sync --apply does for the three blind spots', () => {
  it('rebuilds a changed coupon in a safe order: promotion codes off, coupon deleted, coupon and code made', async () => {
    const fake = await synced();
    theCoupon(fake).redeemBy = 1700000000;
    const kinds = (await planFor(fake, desired)).map((a) => a.kind);
    expect(kinds).toEqual([
      'deactivatePromo',
      'deleteCoupon',
      'createCoupon',
      'createPromo',
    ]);
  });

  it('unarchives a product and keeps its name', async () => {
    const fake = await synced();
    theProduct(fake).active = false;
    await cli(['--apply'], fake);
    expect(theProduct(fake)).toMatchObject({
      name: 'Beginner Heels Workshop',
      active: true,
    });
  });
});
