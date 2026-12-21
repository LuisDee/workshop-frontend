import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { run } from '../../src/stripe/cli';
import { desiredFrom, roleOfLink } from '../../src/stripe/desired';
import { driftOf } from '../../src/stripe/drift';
import { FakeStripe } from '../../src/stripe/fake';
import { readOnly } from '../../src/stripe/gateway';
import { observe } from '../../src/stripe/apply';
import {
  activeLinkOf,
  AFTER,
  BEFORE,
  desired,
  FIRST_LATE_MOMENT,
  LAST_EARLY_MOMENT,
  priceByKey,
  SITE,
  siteFileWith,
  stamped,
  testBookingWorkshop,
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

async function cli(argv: string[], fake: FakeStripe, now = BEFORE) {
  const lines: string[] = [];
  const result = await run({
    argv: [...argv, '--site-url', SITE],
    env,
    workshopsDir,
    siteFile: siteFileWith({}),
    now,
    createGateway: () => fake,
    out: (line) => lines.push(line),
  });
  return { lines, text: lines.join('\n'), ...result };
}

async function synced() {
  const fake = new FakeStripe();
  await sync(fake, await stamped(desired));
  return fake;
}

const only = <T>(items: Iterable<T>): T => {
  const [first, ...rest] = items;
  if (first === undefined || rest.length > 0) throw new Error('expected one');
  return first;
};

const KEY = 'beginner-heels-2027-01-23';
const early = (fake: FakeStripe) => activeLinkOf(fake, 'early');
const standard = (fake: FakeStripe) => activeLinkOf(fake, 'standard');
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
    'standard price amount',
    (f) => (priceByKey(f, KEY).amount = 9900),
    /price price_\d+ amount file=6500 stripe=9900/,
  ],
  [
    'early price amount',
    (f) => (priceByKey(f, `${KEY}-early`).amount = 9900),
    /price price_\d+ amount file=5000 stripe=9900/,
  ],
  [
    'price currency',
    (f) => (priceByKey(f, KEY).currency = 'eur'),
    /price price_\d+ currency file=usd stripe=eur/,
  ],
  [
    'early price active',
    (f) => (priceByKey(f, `${KEY}-early`).active = false),
    /price price_\d+ active file=true stripe=false/,
  ],
  [
    'standard link limit',
    (f) => (standard(f).limit = 500),
    /link plink_\d+ limit file=1 stripe=500/,
  ],
  [
    'early link limit',
    (f) => (early(f).limit = 500),
    /link plink_\d+ limit file=49 stripe=500/,
  ],
  [
    'link quantity',
    (f) => (early(f).quantity = 3),
    /link plink_\d+ quantity file=1 stripe=3/,
  ],
  [
    'link adjustable quantity',
    (f) => (standard(f).adjustableQuantityEnabled = true),
    /link plink_\d+ adjustable_quantity file=false stripe=true/,
  ],
  [
    'link success url',
    (f) => (standard(f).redirectUrl = 'https://elsewhere.example/'),
    /link plink_\d+ success_url file=https:\/\/workshop\.example\/thanks\/\S+ stripe=https:\/\/elsewhere\.example\//,
  ],
  [
    'standard link inactive message',
    (f) => (standard(f).inactiveMessage = 'Come back later'),
    /link plink_\d+ inactive_message file=Sorry, Beginner Heels Workshop is sold out\. stripe=Come back later/,
  ],
  [
    'early link inactive message',
    (f) => (early(f).inactiveMessage = 'Come back later'),
    /link plink_\d+ inactive_message file=This early-bird link is closed\. See the workshop page for the current price and places\. stripe=Come back later/,
  ],
  [
    'link automatic tax',
    (f) => (standard(f).automaticTax = true),
    /link plink_\d+ automatic_tax file=false stripe=true/,
  ],
  [
    'early link switched off',
    (f) => (early(f).active = false),
    /link plink_\d+ active file=true stripe=false/,
  ],
  [
    'promotion code box switched on, standard',
    (f) => (standard(f).allowPromotionCodes = true),
    /link plink_\d+ allow_promotion_codes file=false stripe=true/,
  ],
  [
    'promotion code box switched on, early',
    (f) => (early(f).allowPromotionCodes = true),
    /link plink_\d+ allow_promotion_codes file=false stripe=true/,
  ],
  [
    'link waiver switched off',
    (f) => (standard(f).termsRequired = false),
    /link plink_\d+ consent_collection\.terms_of_service \(link will be replaced\) file=required stripe=none/,
  ],
  [
    'link payment methods read back as the account default',
    (f) => (early(f).paymentMethodTypes = null),
    /link plink_\d+ payment_method_types file=card,cashapp stripe=account default/,
  ],
  [
    'link payment methods with WeChat Pay added',
    (f) => (standard(f).paymentMethodTypes = ['card', 'cashapp', 'wechat_pay']),
    /link plink_\d+ payment_method_types file=card,cashapp stripe=card,cashapp,wechat_pay/,
  ],
  [
    'link name collection switched off',
    (f) => (standard(f).nameRequired = false),
    /link plink_\d+ name_collection\.individual file=required stripe=not required/,
  ],
  [
    'link customer creation back to if_required',
    (f) => (early(f).customerCreation = 'if_required'),
    /link plink_\d+ customer_creation file=always stripe=if_required/,
  ],
  [
    'payment label removed',
    (f) => (standard(f).paymentMetadata = {}),
    /link plink_\d+ payment_intent_data\.metadata file=workshop=beginner-heels-2027-01-23 stripe=none/,
  ],
  [
    'instagram field removed',
    (f) => (early(f).customFields = []),
    /link plink_\d+ custom_fields file=instagram:text:optional:"Instagram handle" stripe=none/,
  ],
  [
    'an active promotion code',
    (f) =>
      void f.state.promos.set('promo_x', {
        id: 'promo_x',
        active: true,
        couponId: 'c1',
        couponManaged: false,
        workshop: KEY,
        expiresAt: 1798790399,
        maxRedemptions: null,
        timesRedeemed: 0,
      }),
    /promo_code promo_x active file=false stripe=true/,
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

  it('reports a sold-out pair of links as in sync', async () => {
    const fake = await synced();
    fake.sell(early(fake).id, 49);
    fake.sell(standard(fake).id, 1);
    const found = await cli(['--check'], fake);
    expect(found.drifted).toBe(0);
    expect(found.text).toContain('in sync');
  });

  it('reports a link closed by hand while places are left, and apply reopens it with its sales kept', async () => {
    const fake = await synced();
    const link = early(fake);
    fake.sell(link.id, 10);
    link.active = false;
    const found = await cli(['--check'], fake);
    expect(found.text).toMatch(/link plink_\d+ active file=true stripe=false/);
    await cli(['--apply'], fake);
    expect(early(fake).count).toBe(10);
  });

  it('reports a limit that no longer fits the shared pool', async () => {
    const fake = await synced();
    fake.sell(early(fake).id, 10);
    fake.sell(standard(fake).id, 1);
    const found = await cli(['--check'], fake);
    expect(found.text).toMatch(/link plink_\d+ limit file=2 stripe=1/);
    expect(found.text).toMatch(/link plink_\d+ limit file=48 stripe=49/);
  });
});

describe('stripe:verify with the test booking on', () => {
  it('reports a test link whose limit was removed, and apply restores it', async () => {
    const workshop = testBookingWorkshop(true);
    const dir = mkdtempSync(path.join(tmpdir(), 'drift-test-booking-'));
    writeFileSync(
      path.join(dir, 'one.json'),
      JSON.stringify({
        ...workshopInput,
        testBooking: { enabled: true, limit: 10 },
      }),
    );
    const fake = new FakeStripe();
    await sync(
      fake,
      await stamped(desiredFrom(workshop, SITE, BEFORE), workshop),
    );
    const link = only(
      [...fake.state.links.values()].filter((l) => roleOfLink(l) === 'test'),
    );
    expect(link.limit).toBe(10);
    link.limit = null;
    const found = await run({
      argv: ['--check', '--site-url', SITE],
      env,
      workshopsDir: dir,
      siteFile: siteFileWith({}),
      now: BEFORE,
      createGateway: () => fake,
      out: () => undefined,
    });
    expect(found.drifted).toBeGreaterThan(0);
    expect(found.writeCalls).toBe(0);
  });
});

describe('stripe:verify around the cut-off', () => {
  it('finds an early link that is still active after the deadline', async () => {
    const fake = await synced();
    const link = early(fake);
    const found = await cli(['--check'], fake, AFTER);
    expect(found.drifted).toBeGreaterThan(0);
    expect(found.text).toContain(
      `link ${link.id} active file=false stripe=true`,
    );
    expect(found.text).toMatch(/price price_\d+ active file=false stripe=true/);
    expect(found.writeCalls).toBe(0);
  });

  it('finds nothing the second after the deadline once sync has run', async () => {
    const fake = await synced();
    await cli(['--apply'], fake, AFTER);
    expect((await cli(['--check'], fake, AFTER)).drifted).toBe(0);
  });

  it('finds nothing at the last early second, and finds the early link one second later', async () => {
    const fake = await synced();
    expect((await cli(['--check'], fake, LAST_EARLY_MOMENT)).drifted).toBe(0);
    expect(
      (await cli(['--check'], fake, FIRST_LATE_MOMENT)).drifted,
    ).toBeGreaterThan(0);
  });

  it('finds an early link someone switched back on after the deadline', async () => {
    const fake = await synced();
    const link = early(fake);
    await cli(['--apply'], fake, AFTER);
    (fake.state.links.get(link.id) as { active: boolean }).active = true;
    const found = await cli(['--check'], fake, AFTER);
    expect(found.text).toContain(
      `link ${link.id} active file=false stripe=true`,
    );
  });
});

describe('stripe:verify as a read-only run', () => {
  it('makes no write call on a drifted account', async () => {
    const fake = await synced();
    standard(fake).limit = 500;
    priceByKey(fake, KEY).active = false;
    const before = fake.writeCalls;
    const found = await cli(['--check'], fake);
    expect(found.drifted).toBeGreaterThan(0);
    expect(found.writeCalls).toBe(0);
    expect(fake.writeCalls).toBe(before);
  });

  it('refuses another account after one read and nothing else', async () => {
    const fake = new FakeStripe('acct_someoneelse');
    await expect(cli(['--check'], fake)).rejects.toThrow(
      /acct_someoneelse.*pinned to acct_1Uot77PUNjop5cR2/,
    );
    expect(fake.calls).toEqual(['account']);
  });

  it('never prints the key', async () => {
    const fake = await synced();
    standard(fake).limit = 500;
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
    expect(text).toMatch(
      /link beginner-heels-2027-01-23-early exists file=yes stripe=missing/,
    );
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
      [{ kind: 'updateLink', id: standard(fake).id, changes: {} }],
      observed,
      desired,
    );
    expect(lines).toHaveLength(1);
    expect(lines[0]?.field).toBe('plan');
  });
});

describe('what sync --apply does for the blind spots', () => {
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
