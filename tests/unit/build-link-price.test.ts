// The build prints priceAt(content) and embeds an active link of that tier.
// A link whose price differs from the printed price must fail the build.
import { describe, expect, it } from 'vitest';
import { formatPrice, priceAt } from '../../src/lib/price';
import { createPayments } from '../../src/payments';
import { FakeStripe } from '../../src/stripe/fake';
import { fakeKey } from './fake-keys';
import {
  AFTER,
  BEFORE,
  desired,
  desiredAfter,
  sync,
  workshopWith,
} from './stripe-support';

const env = {
  APP_ENV: 'preview',
  OFFLINE: 'false',
  STRIPE_SECRET_KEY: fakeKey('rk_test_', 'FAKEFAKEFAKE1234'),
  STRIPE_ACCOUNT_ID: 'acct_1UlmcvDGJ9tJxXeB',
};

const paymentsFor = (
  workshop: ReturnType<typeof workshopWith>,
  fake: FakeStripe,
) =>
  createPayments(false, () =>
    Promise.resolve({ env, workshops: [workshop], createGateway: () => fake }),
  );

describe('the build checks the price the buy link charges', () => {
  it('refuses a standard link that charges the old price, naming both amounts and no key', async () => {
    const fake = new FakeStripe();
    await sync(fake, desiredAfter);
    const edited = workshopWith({ price: 6000 });
    const quote = priceAt(edited, AFTER);
    const error = await paymentsFor(edited, fake)
      .checkoutUrl(edited.slug, quote.tier)
      .then(
        () => undefined,
        (e: unknown) => String(e),
      );
    expect(error).toContain(formatPrice(6000, edited.currency));
    expect(error).toContain(formatPrice(6500, edited.currency));
    expect(error).not.toContain(env.STRIPE_SECRET_KEY);
  });

  it('refuses an early link that charges another price', async () => {
    const fake = new FakeStripe();
    await sync(fake, desired);
    const edited = workshopWith({
      earlyBird: {
        price: 4500,
        deadline: { at: '2026-12-31T23:59:59', zone: 'America/Los_Angeles' },
      },
    });
    await expect(
      paymentsFor(edited, fake).checkoutUrl(edited.slug, 'early'),
    ).rejects.toThrow(/\$45\.00.*\$50\.00|\$50\.00.*\$45\.00/);
  });

  it('hands out the link when its price is the printed price', async () => {
    const fake = new FakeStripe();
    await sync(fake, desired);
    const workshop = workshopWith({});
    const href = await paymentsFor(workshop, fake).checkoutUrl(
      workshop.slug,
      priceAt(workshop, BEFORE).tier,
    );
    const link = [...fake.state.links.values()].find((l) => l.url === href);
    expect(link?.active).toBe(true);
    expect(fake.state.prices.get(link?.priceId ?? '')?.amount).toBe(5000);
  });
});
