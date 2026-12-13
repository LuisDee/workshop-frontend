import { describe, expect, it } from 'vitest';
import { createPayments } from '../../src/payments';
import { FakeStripe } from '../../src/stripe/fake';
import { fakeKey } from './fake-keys';
import {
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
  it('is the sandbox payment link with the early bird code while the early bird runs', async () => {
    const fake = new FakeStripe();
    await sync(fake, desired);
    const link = [...fake.state.links.values()][0];
    const url = new URL(await payments(fake).checkoutUrl(SLUG));
    expect(`${url.origin}${url.pathname}`).toBe(
      `${new URL(link?.url ?? '').origin}${new URL(link?.url ?? '').pathname}`,
    );
    expect(url.searchParams.get('prefilled_promo_code')).toBe(
      desired.earlyBird?.code,
    );
  });

  it('is the bare payment link when the workshop has no early bird', async () => {
    const fake = new FakeStripe();
    await sync(fake, withoutEarlyBird);
    const link = [...fake.state.links.values()][0];
    await expect(
      payments(fake, previewEnv, [
        workshopWith({ earlyBird: undefined }),
      ]).checkoutUrl(SLUG),
    ).resolves.toBe(link?.url);
  });

  it('never writes to Stripe', async () => {
    const fake = new FakeStripe();
    await sync(fake, desired);
    const before = fake.writeCalls;
    await payments(fake).checkoutUrl(SLUG);
    expect(fake.writeCalls).toBe(before);
  });

  it('fails the build with the workshop name when no link exists yet', async () => {
    await expect(payments(new FakeStripe()).checkoutUrl(SLUG)).rejects.toThrow(
      /no active payment link for beginner-heels-workshop.*stripe:sync/,
    );
  });

  it('fails when the file has no workshop with that slug', async () => {
    const fake = new FakeStripe();
    await sync(fake, desired);
    await expect(payments(fake).checkoutUrl('other')).rejects.toThrow(
      /no workshop "other"/,
    );
  });

  it('refuses a live key and never reaches Stripe', async () => {
    const fake = new FakeStripe();
    await sync(fake, desired);
    const calls = fake.calls.length;
    await expect(
      payments(fake, {
        ...previewEnv,
        STRIPE_SECRET_KEY: LIVE_KEY,
      }).checkoutUrl(SLUG),
    ).rejects.toThrow(/secret-key-mode/);
    expect(fake.calls).toHaveLength(calls);
  });

  it('refuses a key from another account', async () => {
    const other = new FakeStripe('acct_other');
    await expect(payments(other).checkoutUrl(SLUG)).rejects.toThrow(
      /pinned to acct_1UlmcvDGJ9tJxXeB/,
    );
  });

  it('refuses a missing key', async () => {
    await expect(
      payments(new FakeStripe(), {
        ...previewEnv,
        STRIPE_SECRET_KEY: undefined,
      }).checkoutUrl(SLUG),
    ).rejects.toThrow(/STRIPE_SECRET_KEY/);
  });

  it('says it is real mode', () => {
    expect(payments(new FakeStripe()).describe()).toEqual({ mode: 'real' });
  });
});
