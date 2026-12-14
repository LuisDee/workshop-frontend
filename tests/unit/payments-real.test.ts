import { describe, expect, it } from 'vitest';
import { createPayments } from '../../src/payments';
import { FakeStripe } from '../../src/stripe/fake';
import { fakeKey } from './fake-keys';
import {
  activeLinkOf,
  desired,
  sync,
  withoutEarlyBird,
  workshopWith,
} from './stripe-support';

const TEST_KEY = fakeKey('rk_test_', 'FAKEFAKEFAKE1234');
const LIVE_KEY = fakeKey('rk_live_', 'FAKEFAKEFAKE1234');
const PINNED = 'acct_1UlmcvDGJ9tJxXeB';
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
      /pinned to acct_1UlmcvDGJ9tJxXeB/,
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
