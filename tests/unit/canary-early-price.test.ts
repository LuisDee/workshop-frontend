// Before the cut-off the page prints the early price and the buy link must
// charge it. A checkout that charges the standard price is a buyer charged
// more than the page showed.
import { describe, expect, it } from 'vitest';
import { runCanary } from '../../src/canary/canary';
import { BEFORE, workshopWith } from './stripe-support';

const HREF = 'https://buy.stripe.com/test_standard_link';

function run(
  checkoutPrice: string,
  workshop = workshopWith({}),
  page?: string,
) {
  return runCanary({
    siteUrl: 'https://workshop.example',
    workshop,
    now: BEFORE,
    fetch: (url) =>
      Promise.resolve(
        url === 'https://workshop.example/'
          ? {
              status: 200,
              text:
                page ??
                `<p>$50.00</p><a data-testid="buy-link" href="${HREF}">Buy</a>`,
            }
          : url.includes('/api/availability/')
            ? { status: 200, text: '{"kind":"known"}' }
            : { status: 200, text: workshop.title },
      ),
    readCheckout: () =>
      Promise.resolve({
        status: 200,
        finalUrl: 'https://checkout.stripe.com/c/pay/cs_test_1',
        bodyText: `${workshop.title} ${checkoutPrice} Pay`,
      }),
  });
}

describe('the canary and the early price', () => {
  it('is red when, before the cut-off, the buy link charges the standard price', async () => {
    const failures = await run('$65.00');
    expect(failures.join('\n')).toContain('$50.00');
  });

  it('is green when the checkout charges the printed early price', async () => {
    expect(await run('$50.00')).toEqual([]);
  });
});

describe('the canary on a workshop that is not selling', () => {
  const cancelled = workshopWith({ status: 'cancelled' });
  const input = (page: string, availability: string) => ({
    siteUrl: 'https://workshop.example',
    workshop: cancelled,
    now: BEFORE,
    fetch: (url: string) =>
      Promise.resolve(
        url === 'https://workshop.example/'
          ? { status: 200, text: page }
          : url.includes('/api/availability/')
            ? { status: 200, text: availability }
            : { status: 200, text: cancelled.title },
      ),
    readCheckout: () => Promise.reject(new Error('checkout must not be read')),
  });

  it('is red when the page still carries a buy link', async () => {
    const failures = await runCanary(
      input(
        `<a data-testid="buy-link" href="${HREF}">Buy</a>`,
        '{"kind":"closed"}',
      ),
    );
    expect(failures.join('\n')).toContain('expected none');
  });

  it('is green with no buy link and a closed availability answer', async () => {
    expect(
      await runCanary(input('<p>Cancelled</p>', '{"kind":"closed"}')),
    ).toEqual([]);
  });

  it('is red when the endpoint still offers places', async () => {
    const failures = await runCanary(
      input('<p>Cancelled</p>', '{"kind":"known"}'),
    );
    expect(failures.join('\n')).toContain('"closed"');
  });
});
