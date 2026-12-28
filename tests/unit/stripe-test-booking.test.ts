import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { run } from '../../src/stripe/cli';
import { readPlaces } from '../../src/availability/read';
import { apply, observe, sync as runSync } from '../../src/stripe/apply';
import { driftOf } from '../../src/stripe/drift';
import { desiredFrom, roleOfLink } from '../../src/stripe/desired';
import { FakeStripe } from '../../src/stripe/fake';
import type { Desired, ObservedCoupon } from '../../src/stripe/model';
import { plan } from '../../src/stripe/plan';
import { createRealGateway, type StripeClient } from '../../src/stripe/real';
import {
  renderAction,
  renderDrift,
  renderPlan,
  renderTestBooking,
} from '../../src/stripe/render';
import {
  BEFORE,
  FAKE_PROMO_CODE,
  planFor,
  siteFileWith,
  SITE,
  workshopInput,
  sync,
  withTestBooking,
  workshopWith,
  writesDuring,
} from './stripe-support';

const KEY = 'beginner-heels-2027-01-23';
const PRODUCT = 'workshop-beginner-heels-workshop';

const on: Desired = desiredFrom(workshopWith(withTestBooking), SITE, BEFORE);
const off: Desired = desiredFrom(
  workshopWith({ testBooking: { enabled: false, limit: 10 } }),
  SITE,
  BEFORE,
);
const COUPON = on.testBooking.couponId;

type EditableCoupon = {
  -readonly [K in keyof ObservedCoupon]: ObservedCoupon[K];
};

const present = <T>(value: T | undefined, what: string): T => {
  if (value === undefined) throw new Error(`fixture has no ${what}`);
  return value;
};

const links = (fake: FakeStripe) => [...fake.state.links.values()];
const testLinks = (fake: FakeStripe) =>
  links(fake).filter((l) => roleOfLink(l) === 'test');
const publicLinks = (fake: FakeStripe) =>
  links(fake).filter((l) => roleOfLink(l) !== 'test');
const promos = (fake: FakeStripe) => [...fake.state.promos.values()];
const activePromo = (fake: FakeStripe) => promos(fake).filter((p) => p.active);

async function settled(want: Desired = on) {
  const fake = new FakeStripe();
  await sync(fake, want);
  return fake;
}

const drifts = async (fake: FakeStripe, want: Desired = on) => {
  const seen = await observe(fake, want);
  return driftOf(plan(want, seen), seen, want).map(renderDrift);
};

describe('a clean account with the switch on', () => {
  it('gets one coupon, one capped code that expires at the start, and one test link', async () => {
    const fake = await settled();
    expect(await fake.getCoupon(COUPON)).toEqual({
      id: COUPON,
      percentOff: 100,
      appliesToProducts: [PRODUCT],
      maxRedemptions: 10,
      timesRedeemed: 0,
      valid: true,
      managed: true,
      workshop: KEY,
    });
    expect(promos(fake)).toEqual([
      {
        id: expect.any(String) as string,
        active: true,
        couponId: COUPON,
        couponManaged: true,
        workshop: KEY,
        expiresAt: on.testBooking.promoExpiresAt,
        maxRedemptions: 10,
        timesRedeemed: 0,
      },
    ]);
    const [test] = testLinks(fake);
    expect(testLinks(fake)).toHaveLength(1);
    expect(test).toMatchObject({
      active: true,
      limit: 10,
      allowPromotionCodes: true,
      metadata: { workshop: KEY, test_booking: 'true' },
      customerCreation: 'always',
      nameRequired: true,
    });
    const standard = publicLinks(fake).find(
      (l) => roleOfLink(l) === 'standard',
    );
    expect(test?.priceId).toBe(standard?.priceId);
  });

  it('tags the coupon and the code with the workshop key, as the test link is', async () => {
    const fake = await settled();
    expect(await fake.getCoupon(COUPON)).toMatchObject({ workshop: KEY });
    expect(promos(fake)).toEqual([expect.objectContaining({ workshop: KEY })]);
  });

  it('keeps both public links without a promotion code box', async () => {
    const fake = await settled();
    expect(publicLinks(fake)).toHaveLength(2);
    for (const l of publicLinks(fake)) {
      expect(l.allowPromotionCodes).toBe(false);
    }
  });

  it('plans nothing and writes nothing the second time', async () => {
    const fake = await settled();
    expect(await planFor(fake, on)).toEqual([]);
    expect(await writesDuring(fake, () => sync(fake, on))).toBe(0);
    expect(await drifts(fake)).toEqual([]);
  });

  it('converges after a crash at any single write, with no second coupon, code or test link', async () => {
    const clean = await settled();
    const writes = clean.writeCalls;
    for (let crashAt = 0; crashAt < writes; crashAt += 1) {
      const fake = new FakeStripe();
      fake.crashAfter(crashAt);
      await expect(runSync(fake, on)).rejects.toThrow(/crashed/);
      fake.crashAfter(Infinity);
      await runSync(fake, on);
      expect(await planFor(fake, on)).toEqual([]);
      expect(fake.state.coupons.size).toBe(1);
      expect(promos(fake)).toHaveLength(1);
      expect(testLinks(fake)).toHaveLength(1);
    }
  });
});

describe('the switch', () => {
  it('turns the test link and the code off, and leaves the coupon', async () => {
    const fake = await settled();
    await sync(fake, off);
    expect(testLinks(fake).every((l) => !l.active)).toBe(true);
    expect(activePromo(fake)).toEqual([]);
    expect(fake.state.coupons.has(COUPON)).toBe(true);
    expect(await planFor(fake, off)).toEqual([]);
  });

  it('turns them on again with the same code, making no new one', async () => {
    const fake = await settled();
    const [first] = promos(fake);
    await sync(fake, off);
    await sync(fake, on);
    expect(promos(fake).map((p) => p.id)).toEqual([first?.id]);
    expect(activePromo(fake)).toHaveLength(1);
    expect(testLinks(fake)).toHaveLength(1);
    expect(testLinks(fake)[0]?.active).toBe(true);
  });

  it('makes nothing on a clean account with the switch off', async () => {
    const fake = await settled(off);
    expect(fake.state.coupons.size).toBe(0);
    expect(promos(fake)).toEqual([]);
    expect(testLinks(fake)).toEqual([]);
  });
});

describe('what stripe:verify refuses', () => {
  it('a public link that allows promotion codes', async () => {
    const fake = await settled();
    const standard = present(
      publicLinks(fake).find((l) => roleOfLink(l) === 'standard'),
      'standard link',
    );
    standard.allowPromotionCodes = true;
    expect(await drifts(fake)).toEqual([
      `link ${standard.id} allow_promotion_codes file=false stripe=true`,
    ]);
    await sync(fake, on);
    expect(standard.allowPromotionCodes).toBe(false);
  });

  it('a second active promotion code of our coupon, and one of our scheme or metadata on another coupon', async () => {
    const fake = await settled();
    fake.state.promos.set('promo_stray', {
      id: 'promo_stray',
      active: true,
      couponId: 'someone-elses',
      couponManaged: true,
      workshop: null,
      expiresAt: null,
      maxRedemptions: null,
      timesRedeemed: 0,
    });
    fake.state.promos.set('promo_zzz', {
      ...present(promos(fake)[0], 'promotion code'),
      id: 'promo_zzz',
    });
    const lines = await drifts(fake);
    expect(lines).toEqual([
      'promo_code promo_stray active file=false stripe=true',
      'promo_code promo_zzz active file=false stripe=true',
    ]);
    await sync(fake, on);
    expect(activePromo(fake)).toHaveLength(1);
    expect(activePromo(fake)[0]?.id).not.toBe('promo_zzz');
    expect(fake.state.promos.get('promo_stray')?.active).toBe(false);
  });

  it('an old-limit code of our scheme is deactivated', async () => {
    const fake = await settled();
    fake.state.promos.set('promo_old', {
      ...present(promos(fake)[0], 'promotion code'),
      id: 'promo_old',
      couponId: `test-${KEY}-5`,
    });
    await sync(fake, on);
    expect(fake.state.promos.get('promo_old')?.active).toBe(false);
    expect(activePromo(fake)).toHaveLength(1);
  });

  describe('a code that is not ours', () => {
    const unrelated = {
      id: 'promo_dashboard',
      active: true,
      couponId: 'dashboard-10',
      couponManaged: false,
      workshop: null,
      expiresAt: null,
      maxRedemptions: null,
      timesRedeemed: 0,
    };

    it.each([
      ['on', on],
      ['off', off],
    ])(
      'is left active and unreported by --check, switch %s',
      async (_n, want) => {
        const fake = await settled(want);
        fake.state.promos.set(unrelated.id, { ...unrelated });
        expect(await drifts(fake, want)).toEqual([]);
        expect(await planFor(fake, want)).toEqual([]);
        expect(await writesDuring(fake, () => sync(fake, want))).toBe(0);
        expect(fake.state.promos.get(unrelated.id)?.active).toBe(true);
      },
    );

    it('stays active through a sync that does other work, and the second run does nothing', async () => {
      const fake = new FakeStripe();
      fake.state.promos.set(unrelated.id, { ...unrelated });
      await sync(fake, on);
      expect(fake.state.promos.get(unrelated.id)?.active).toBe(true);
      expect(await planFor(fake, on)).toEqual([]);
      expect(await writesDuring(fake, () => sync(fake, on))).toBe(0);
      await sync(fake, off);
      expect(fake.state.promos.get(unrelated.id)?.active).toBe(true);
      expect(activePromo(fake).map((p) => p.id)).toEqual([unrelated.id]);
    });

    it('is named by id only, and never by its code', async () => {
      const fake = await settled();
      fake.state.promos.set(unrelated.id, { ...unrelated });
      const seen = await observe(fake, on);
      const lines = renderTestBooking(on, seen);
      expect(lines).toContain('left alone: promo_dashboard');
      expect(lines.join('\n')).not.toContain(FAKE_PROMO_CODE);
      const gone = renderTestBooking(off, seen);
      expect(gone).toContain('left alone: promo_dashboard');
      expect(
        renderTestBooking(on, { ...seen, promos: [] }).join('\n'),
      ).not.toContain('left alone');
    });

    it('lists only active unrelated codes in id order, even with test booking off', async () => {
      const fake = await settled();
      const seen = {
        links: links(fake),
        promos: [
          ...promos(fake),
          unrelated,
          { ...unrelated, id: 'promo_archived', active: false },
          { ...unrelated, id: 'promo_bonus' },
        ],
      };
      const lines = renderTestBooking(off, seen);
      expect(lines).toContain('test booking: off');
      expect(lines.filter((line) => line.startsWith('left alone:'))).toEqual([
        'left alone: promo_bonus',
        'left alone: promo_dashboard',
      ]);
    });

    it('distinguishes a missing workshop code from a closed test link', async () => {
      const fake = await settled();
      const test = present(testLinks(fake)[0], 'test link');
      const open = renderTestBooking(on, {
        links: links(fake),
        promos: [unrelated],
      });
      expect(open).toContain('test booking: no promotion code yet');
      expect(open).toContain(
        'test booking: the test link is open. Find it in the Stripe Dashboard under Payment Links.',
      );

      test.active = false;
      const closed = renderTestBooking(on, {
        links: links(fake),
        promos: [unrelated, ...promos(fake)],
      });
      expect(closed).toContain(
        'test booking: the promotion code exists. Read it in the Stripe Dashboard under Coupons.',
      );
      expect(closed).toContain('test booking: no open test link yet');
    });
  });

  it.each([
    [
      'not 100% off',
      (c: EditableCoupon) => (c.percentOff = 50),
      /percent_off file=100 stripe=50/,
    ],
    [
      'not limited to the product',
      (c: EditableCoupon) => (c.appliesToProducts = []),
      /applies_to\.products file=workshop-beginner-heels-workshop stripe=every product/,
    ],
    [
      'with no cap',
      (c: EditableCoupon) => (c.maxRedemptions = null),
      /max_redemptions file=10 stripe=none/,
    ],
    [
      'not made by the sync',
      (c: EditableCoupon) => (c.managed = false),
      /managed_by file=workshop-sync stripe=none/,
    ],
  ])('a coupon %s, and sync makes it right again', async (_n, edit, line) => {
    const fake = await settled();
    const coupon = present(fake.state.coupons.get(COUPON), 'coupon');
    edit(coupon);
    expect((await drifts(fake)).join('\n')).toMatch(line);
    await sync(fake, on);
    expect(await drifts(fake)).toEqual([]);
    expect(await fake.getCoupon(COUPON)).toMatchObject({
      percentOff: 100,
      appliesToProducts: [PRODUCT],
      maxRedemptions: 10,
      managed: true,
    });
    expect(activePromo(fake)).toHaveLength(1);
  });

  it('a coupon with no workshop tag, and sync tags it', async () => {
    const fake = await settled();
    present(fake.state.coupons.get(COUPON), 'coupon').workshop = null;
    expect((await drifts(fake)).join('\n')).toContain(
      `coupon ${COUPON} metadata.workshop file=${KEY} stripe=none`,
    );
    await sync(fake, on);
    expect(await drifts(fake)).toEqual([]);
    expect(await fake.getCoupon(COUPON)).toMatchObject({ workshop: KEY });
  });

  it('a code with no workshop tag, and sync replaces it with a tagged one', async () => {
    const fake = await settled();
    const code = present(promos(fake)[0], 'promotion code');
    code.workshop = null;
    expect((await drifts(fake)).join('\n')).toContain(
      `promo_code ${code.id} metadata.workshop file=${KEY} stripe=none`,
    );
    await sync(fake, on);
    expect(await drifts(fake)).toEqual([]);
    expect(activePromo(fake)).toEqual([
      expect.objectContaining({ workshop: KEY }),
    ]);
  });

  it('a test link with the wrong limit', async () => {
    const fake = await settled();
    const test = present(testLinks(fake)[0], 'test link');
    test.limit = 500;
    expect(await drifts(fake)).toEqual([
      `link ${test.id} limit file=10 stripe=500`,
    ]);
  });

  it('a test link that lost its marker: it reads as a second public link, and the test link is missing', async () => {
    const fake = await settled();
    const test = present(testLinks(fake)[0], 'test link');
    test.metadata = { workshop: KEY, tier: 'standard' };
    const lines = (await drifts(fake)).join('\n');
    expect(lines).toContain(`link ${test.id} active file=false stripe=true`);
    expect(lines).toMatch(/link test .* exists file=yes stripe=missing/);
  });

  it('a missing coupon, code and test link', async () => {
    expect(await drifts(new FakeStripe())).toEqual(
      expect.arrayContaining([
        `coupon ${COUPON} exists file=yes stripe=missing`,
        `promo_code of coupon ${COUPON} exists file=yes stripe=missing`,
      ]),
    );
  });
});

describe('a coupon observed with the right terms', () => {
  it('plans nothing, and the same coupon read without its product list is rebuilt', async () => {
    const fake = await settled();
    const seen = await observe(fake, on);
    expect(plan(on, seen)).toEqual([]);
    const blind = {
      ...seen,
      coupon: present(seen.coupon, 'coupon'),
    };
    blind.coupon = { ...blind.coupon, appliesToProducts: [] };
    const actions = plan(on, blind);
    expect(actions.map((a) => a.kind)).toContain('deleteCoupon');
    expect(renderPlan(actions)).toContain(
      `- coupon  ${COUPON}  delete (its terms differ from the workshop file)`,
    );
  });
});

describe('the printed test booking plan', () => {
  it('shows the expiry at workshop start in UTC and the checkout requirements', async () => {
    const lines = renderPlan(await planFor(new FakeStripe(), on));
    const promo = lines.find((line) => line.startsWith('+ promo code'));
    const expiry = present(promo?.match(/expires (\S+Z)/)?.[1], 'UTC expiry');
    expect(Date.parse(expiry) / 1000).toBe(
      workshopWith(withTestBooking).start.epoch,
    );
    const test = lines.find((line) => line.startsWith('+ link test'));
    expect(test).toContain('waiver=required');
    expect(test).toContain('payment_methods=card,cashapp');
    expect(test).toContain('custom_fields=instagram');
  });

  it('prints waiver=none and separates multiple field names', () => {
    const link = on.testBooking.link;
    const test = renderAction({
      kind: 'createTestLink',
      priceId: null,
      priceLookupKey: KEY,
      limit: on.testBooking.limit,
      settings: {
        ...link,
        termsRequired: false,
        customFields: [
          ...link.customFields,
          { key: 'studio', label: 'Studio', type: 'text', optional: true },
        ],
      },
    });
    expect(test).toContain('waiver=none');
    expect(test).toContain('custom_fields=instagram,studio');
  });
});

describe('a code that is done', () => {
  it('used up: no new code, no new test link, nothing to change', async () => {
    const fake = await settled();
    const code = present(promos(fake)[0], 'promotion code');
    for (let i = 0; i < 10; i += 1) fake.redeemPromo(code.id);
    const test = present(testLinks(fake)[0], 'test link');
    fake.sell(test.id, 10);
    expect(test.active).toBe(false);
    expect(await planFor(fake, on)).toEqual([]);
    expect(await writesDuring(fake, () => sync(fake, on))).toBe(0);
    expect(promos(fake)).toHaveLength(1);
  });

  it('expired: no new code', async () => {
    const fake = await settled();
    const code = present(promos(fake)[0], 'promotion code');
    code.active = false;
    const later = desiredFrom(
      workshopWith(withTestBooking),
      SITE,
      new Date((on.testBooking.promoExpiresAt - 10) * 1000),
    );
    code.expiresAt = later.testBooking.asOf - 1;
    const plans = plan(later, await observe(fake, later));
    expect(plans.map((a) => a.kind)).not.toContain('createPromo');
    expect(plans.map((a) => a.kind)).not.toContain('setPromoActive');
  });

  it('switched off by hand with uses left: switched on again', async () => {
    const fake = await settled();
    const code = present(promos(fake)[0], 'promotion code');
    code.active = false;
    await sync(fake, on);
    expect(fake.state.promos.get(code.id)?.active).toBe(true);
    expect(promos(fake)).toHaveLength(1);
  });

  it('a test link switched off by hand with places left: switched on again, not remade', async () => {
    const fake = await settled();
    const test = present(testLinks(fake)[0], 'test link');
    test.active = false;
    await sync(fake, on);
    expect(testLinks(fake)).toHaveLength(1);
    expect(testLinks(fake)[0]?.active).toBe(true);
  });

  it('a second active test link is closed, the oldest stays', async () => {
    const fake = await settled();
    const test = present(testLinks(fake)[0], 'test link');
    const { id } = await fake.createLink({
      ...on.testBooking.link,
      priceId: test.priceId,
      limit: 10,
    });
    await sync(fake, on);
    expect(fake.state.links.get(test.id)?.active).toBe(true);
    expect(fake.state.links.get(id)?.active).toBe(false);
  });
});

describe('capacity ignores the test link', () => {
  it('ten test bookings leave every place for sale and the plan unchanged', async () => {
    const want = desiredFrom(
      workshopWith({ ...withTestBooking, capacity: 55 }),
      SITE,
      BEFORE,
    );
    const fake = await settled(want);
    const before = publicLinks(fake).map((l) => [l.id, l.limit, l.count]);
    const test = present(testLinks(fake)[0], 'test link');
    const code = present(promos(fake)[0], 'promotion code');
    for (let i = 0; i < 10; i += 1) fake.redeemPromo(code.id);
    fake.sell(test.id, 10);
    expect(test.active).toBe(false);
    expect(publicLinks(fake).map((l) => [l.id, l.limit, l.count])).toEqual(
      before,
    );
    expect(await planFor(fake, want)).toEqual([]);
    const places = await readPlaces(
      fake,
      { lookupKey: KEY, testCouponId: want.testBooking.couponId },
      { timeoutMs: 1000, now: () => BEFORE, log: () => undefined },
    );
    expect(places).toMatchObject({
      kind: 'known',
      limit: 55,
      count: 0,
      left: 55,
      soldOut: false,
    });
  });

  it('a paid sale on a public link still moves the places, with the test link beside it', async () => {
    const want = desiredFrom(
      workshopWith({ ...withTestBooking, capacity: 55 }),
      SITE,
      BEFORE,
    );
    const fake = await settled(want);
    const standard = present(
      publicLinks(fake).find((l) => roleOfLink(l) === 'standard'),
      'standard link',
    );
    fake.sell(standard.id, 1);
    await sync(fake, want);
    const places = await readPlaces(
      fake,
      { lookupKey: KEY },
      { timeoutMs: 1000, now: () => BEFORE, log: () => undefined },
    );
    expect(places).toMatchObject({ kind: 'known', count: 1, left: 54 });
  });
});

describe('the promotion code value never leaves the adapter', () => {
  const stripeCode = {
    id: 'promo_real',
    code: FAKE_PROMO_CODE,
    active: true,
    promotion: { type: 'coupon', coupon: COUPON },
    expires_at: 1800734400,
    max_redemptions: 10,
    times_redeemed: 0,
    metadata: {},
  };
  const client = {
    promotionCodes: {
      list: () => ({
        autoPagingToArray: () => Promise.resolve([stripeCode]),
      }),
    },
  } as unknown as StripeClient;
  const gateway = createRealGateway(
    ['rk', 'test', 'NOVALUENOVALUE1234567890'].join('_'),
    client,
  );

  it('reads a code with no value field at all', async () => {
    const [seen] = await gateway.listActivePromoCodes();
    expect(seen).toEqual({
      id: 'promo_real',
      active: true,
      couponId: COUPON,
      couponManaged: false,
      workshop: null,
      expiresAt: 1800734400,
      maxRedemptions: 10,
      timesRedeemed: 0,
    });
    expect(
      JSON.stringify(await gateway.listPromoCodes({ coupon: COUPON })),
    ).not.toContain(FAKE_PROMO_CODE);
  });

  it('prints the plan, the drift and the test booking lines without it', async () => {
    const fake = await settled();
    const seen = await observe(fake, on);
    const everything = [
      ...renderPlan(plan(on, seen)),
      ...renderPlan(plan(off, seen)),
      ...renderTestBooking(on, seen),
      ...driftOf(plan(off, seen), seen, off).map(renderDrift),
      JSON.stringify(seen),
    ].join('\n');
    expect(everything).not.toContain(FAKE_PROMO_CODE);
    expect(renderTestBooking(on, seen).join('\n')).toContain(
      'Read it in the Stripe Dashboard under Coupons',
    );
  });

  it('applies the whole plan on a clean account without a code in any call or result', async () => {
    const fake = new FakeStripe();
    const done = await apply(fake, plan(on, await observe(fake, on)));
    expect(JSON.stringify(done) + fake.calls.join()).not.toContain(
      FAKE_PROMO_CODE,
    );
    expect(done.map((d) => d.action.kind)).toEqual(
      expect.arrayContaining(['createCoupon', 'createPromo', 'createTestLink']),
    );
  });
});

describe('stripe:sync and stripe:verify on the command line', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'workshops-'));
  writeFileSync(
    path.join(dir, 'one.json'),
    JSON.stringify({ ...workshopInput, ...withTestBooking }),
  );
  const site = siteFileWith({ sandboxUrl: 'https://sandbox.workers.example' });
  const env = {
    STRIPE_SECRET_KEY: ['rk', 'test', 'CLICLICLI1234567890'].join('_'),
  };

  async function cli(argv: string[], fake: FakeStripe) {
    const lines: string[] = [];
    const result = await run({
      argv,
      env,
      workshopsDir: dir,
      siteFile: site,
      now: BEFORE,
      createGateway: () => fake,
      out: (line) => lines.push(line),
    });
    return { text: lines.join('\n'), result };
  }

  it('says the code exists and where to read it, and prints no value or test link address', async () => {
    const fake = new FakeStripe();
    const { text } = await cli(['--apply'], fake);
    expect(text).toContain('+ coupon');
    expect(text).toContain('+ promo code');
    expect(text).toContain('+ link test');
    expect(text).toContain(
      'test booking: the promotion code exists. Read it in the Stripe Dashboard under Coupons.',
    );
    expect(text).not.toContain(FAKE_PROMO_CODE);
    const testLink = present(
      [...fake.state.links.values()].find((l) => roleOfLink(l) === 'test'),
      'test link',
    );
    expect(testLink.url).not.toBe('');
    expect(text).not.toContain(testLink.url);
    expect((await cli(['--apply'], fake)).text).toContain('write calls: 0');
  });

  it('verify exits with drift when a public link allows promotion codes', async () => {
    const fake = new FakeStripe();
    await cli(['--apply'], fake);
    expect((await cli(['--check'], fake)).result.drifted).toBe(0);
    const standard = [...fake.state.links.values()].find(
      (l) => roleOfLink(l) === 'standard',
    );
    present(standard, 'standard link').allowPromotionCodes = true;
    const found = await cli(['--check'], fake);
    expect(found.result.drifted).toBe(1);
    expect(found.text).toContain(
      'allow_promotion_codes file=false stripe=true',
    );
  });
});
