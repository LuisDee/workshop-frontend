import { describe, expect, it } from 'vitest';
import { createPayments } from '../../src/payments';
import { desiredFrom } from '../../src/stripe/desired';
import { FakeStripe } from '../../src/stripe/fake';
import { fakeKey } from './fake-keys';
import {
  BEFORE,
  FIRST_LATE_MOMENT,
  SITE,
  workshopInput,
  activeLinkOf,
  desired,
  sync,
  withoutEarlyBird,
  workshopWith,
} from './stripe-support';

const TEST_KEY = fakeKey('rk_test_', 'FAKEFAKEFAKE1234');
const LIVE_KEY = fakeKey('rk_live_', 'FAKEFAKEFAKE1234');
const PINNED = 'acct_1Uot77PUNjop5cR2';
const SLUG = 'beginner-heels-workshop';

const previewEnv = {
  APP_ENV: 'preview',
  OFFLINE: 'false',
  STRIPE_SECRET_KEY: TEST_KEY,
  STRIPE_PUBLISHABLE_KEY: fakeKey('pk_test_', 'FAKEFAKEFAKE5678'),
  STRIPE_ACCOUNT_ID: PINNED,
};

function payments(
  fake: FakeStripe,
  env: Record<string, string | undefined> = previewEnv,
  workshops = [workshopWith({})],
) {
  return createPayments(false, () =>
    Promise.resolve({ env, workshops, createGateway: () => fake }),
  );
}

describe('the real checkout address', () => {
  it('is the early payment link for the early tier, with no code to type', async () => {
    const fake = new FakeStripe();
    await sync(fake, desired);
    const url = await payments(fake).checkoutUrl(SLUG, 'early');
    expect(url).toBe(activeLinkOf(fake, 'early').url);
    expect(new URL(url).searchParams.has('prefilled_promo_code')).toBe(false);
  });

  it('is the standard payment link for the standard tier', async () => {
    const fake = new FakeStripe();
    await sync(fake, desired);
    await expect(payments(fake).checkoutUrl(SLUG, 'standard')).resolves.toBe(
      activeLinkOf(fake, 'standard').url,
    );
  });

  it('has no early link when the workshop has no early bird', async () => {
    const fake = new FakeStripe();
    await sync(fake, withoutEarlyBird);
    const withNone = payments(fake, previewEnv, [
      workshopWith({ earlyBird: undefined }),
    ]);
    await expect(withNone.checkoutUrl(SLUG, 'standard')).resolves.toBe(
      activeLinkOf(fake, 'standard').url,
    );
    await expect(withNone.checkoutUrl(SLUG, 'early')).rejects.toThrow(
      /no active early payment link/,
    );
  });

  it('never writes to Stripe', async () => {
    const fake = new FakeStripe();
    await sync(fake, desired);
    const before = fake.writeCalls;
    await payments(fake).checkoutUrl(SLUG, 'standard');
    expect(fake.writeCalls).toBe(before);
  });

  it('fails the build with the workshop name when no link exists yet', async () => {
    await expect(
      payments(new FakeStripe()).checkoutUrl(SLUG, 'standard'),
    ).rejects.toThrow(
      /no active standard payment link for beginner-heels-workshop.*stripe:sync/,
    );
  });

  it('fails when the file has no workshop with that slug', async () => {
    const fake = new FakeStripe();
    await sync(fake, desired);
    await expect(
      payments(fake).checkoutUrl('other', 'standard'),
    ).rejects.toThrow(/no workshop "other"/);
  });

  it('refuses a live key and never reaches Stripe', async () => {
    const fake = new FakeStripe();
    await sync(fake, desired);
    const calls = fake.calls.length;
    await expect(
      payments(fake, {
        ...previewEnv,
        STRIPE_SECRET_KEY: LIVE_KEY,
      }).checkoutUrl(SLUG, 'standard'),
    ).rejects.toThrow(/secret-key-mode/);
    expect(fake.calls).toHaveLength(calls);
  });

  it('refuses a key from another account', async () => {
    const other = new FakeStripe('acct_other');
    await expect(payments(other).checkoutUrl(SLUG, 'standard')).rejects.toThrow(
      /pinned to acct_1Uot77PUNjop5cR2/,
    );
  });

  it('refuses a missing key', async () => {
    await expect(
      payments(new FakeStripe(), {
        ...previewEnv,
        STRIPE_SECRET_KEY: undefined,
      }).checkoutUrl(SLUG, 'standard'),
    ).rejects.toThrow(/STRIPE_SECRET_KEY/);
  });

  it('says it is real mode', () => {
    expect(payments(new FakeStripe()).describe()).toEqual({ mode: 'real' });
  });
});

describe('the build offer from one account read', () => {
  it('switches to standard at the cap even if Stripe still marks early active', async () => {
    const fake = new FakeStripe();
    await sync(fake);
    const early = activeLinkOf(fake, 'early');
    const standard = activeLinkOf(fake, 'standard');
    const workshop = workshopWith({
      earlyBird: { ...workshopInput.earlyBird, places: 2 },
    });
    fake.sell(early.id, 2);
    expect(
      await payments(fake, previewEnv, [workshop]).offer(workshop, BEFORE),
    ).toEqual({ tier: 'standard', href: standard.url });
  });

  it('resolves a full early link before the deadline and ignores a lagging active flag', async () => {
    const fake = new FakeStripe();
    await sync(fake);
    const early = activeLinkOf(fake, 'early');
    fake.sell(early.id, desired.capacity - 1);
    const port = payments(fake);
    const expected = {
      tier: 'standard',
      href: activeLinkOf(fake, 'standard').url,
    };
    expect(await port.offer(workshopWith({}), BEFORE)).toEqual(expected);
    early.active = true;
    expect(await port.offer(workshopWith({}), BEFORE)).toEqual(expected);
  });

  it('keeps a correctly priced standby URL and allows it to be missing', async () => {
    const fake = new FakeStripe();
    await sync(fake);
    const early = activeLinkOf(fake, 'early');
    const standard = activeLinkOf(fake, 'standard');
    standard.active = false;
    const port = payments(fake);
    expect(await port.offer(workshopWith({}), BEFORE)).toEqual({
      tier: 'early',
      href: early.url,
      standard: standard.url,
    });
    fake.state.links.delete(standard.id);
    expect(await port.offer(workshopWith({}), BEFORE)).toEqual({
      tier: 'early',
      href: early.url,
    });
  });

  it('refuses a wrong open standard price but omits that link once closed', async () => {
    const fake = new FakeStripe();
    await sync(fake);
    const edited = workshopWith({ price: 7000 });
    const port = payments(fake, previewEnv, [edited]);
    await expect(port.offer(edited, BEFORE)).rejects.toThrow(
      /standard link.*charges/,
    );
    activeLinkOf(fake, 'standard').active = false;
    expect(await port.offer(edited, BEFORE)).toEqual({
      tier: 'early',
      href: activeLinkOf(fake, 'early').url,
    });
  });

  it('omits an obsolete closed standard link after repricing the last place', async () => {
    const fake = new FakeStripe();
    await sync(fake);
    const early = activeLinkOf(fake, 'early');
    fake.sell(early.id, desired.capacity - 1);
    await sync(fake);
    const edited = workshopWith({ price: 7000 });
    await sync(fake, desiredFrom(edited, SITE, BEFORE));
    const port = payments(fake, previewEnv, [edited]);
    expect(await port.offer(edited, BEFORE)).toEqual({
      tier: 'early',
      href: early.url,
    });
    await expect(port.offer(edited, FIRST_LATE_MOMENT)).rejects.toThrow(
      /no active standard/,
    );
  });

  it('bakes the standard link sync reopens after a terms change', async () => {
    const fake = new FakeStripe();
    const workshop = workshopWith({ waiverRequired: true });
    const on = desiredFrom(workshop, SITE, BEFORE);
    await sync(fake, on);
    await sync(
      fake,
      desiredFrom(workshopWith({ waiverRequired: false }), SITE, BEFORE),
    );
    await sync(fake, on);
    fake.sell(activeLinkOf(fake, 'early').id, workshop.capacity - 1);
    await sync(fake, on);
    const port = payments(fake, previewEnv, [workshop]);
    const offer = await port.offer(workshop, BEFORE);
    await sync(fake, desiredFrom(workshop, SITE, FIRST_LATE_MOMENT));
    expect(offer).toMatchObject({
      tier: 'early',
      standard: activeLinkOf(fake, 'standard').url,
    });
  });

  it('chooses the oldest matching standby and breaks creation ties by id', async () => {
    const fake = new FakeStripe();
    await sync(fake);
    const standard = activeLinkOf(fake, 'standard');
    standard.active = false;
    for (const [id, age] of [
      ['a', 0],
      ['c', 1],
      ['b', 1],
      ['old-terms', 2],
    ] as const) {
      fake.state.links.set(id, {
        ...standard,
        id,
        url: `${standard.url}_${id}`,
        created: standard.created - age,
        termsRequired:
          id === 'old-terms' ? !standard.termsRequired : standard.termsRequired,
      });
    }
    const workshop = workshopWith({});
    expect(await payments(fake).offer(workshop, BEFORE)).toMatchObject({
      tier: 'early',
      standard: `${standard.url}_b`,
    });
  });

  it('uses the closed standard address only during the deadline handover', async () => {
    const fake = new FakeStripe();
    const workshop = workshopWith({
      capacity: 5,
      earlyBird: { ...workshopInput.earlyBird, places: 5 },
    });
    const before = desiredFrom(workshop, SITE, BEFORE);
    await sync(fake, before);
    const standard = activeLinkOf(fake, 'standard');
    fake.sell(activeLinkOf(fake, 'early').id, workshop.capacity - 1);
    await sync(fake, before);
    const port = payments(fake, previewEnv, [workshop]);
    await expect(port.checkoutUrl(SLUG, 'standard')).rejects.toThrow(
      /no active standard/,
    );
    expect(await port.offer(workshop, FIRST_LATE_MOMENT)).toEqual({
      tier: 'standard',
      href: standard.url,
    });
    fake.sell(activeLinkOf(fake, 'early').id, 1);
    for (const now of [BEFORE, FIRST_LATE_MOMENT]) {
      await expect(port.offer(workshop, now)).rejects.toThrow(
        /no active standard/,
      );
    }
  });
});
