import { describe, expect, it } from 'vitest';
import { runCanary } from '../../src/canary/canary';
import { BEFORE, workshopWith } from './stripe-support';

const HEALTHY_RECORD =
  '{"state":"ok","serverNow":2,"lastRunAt":1,"ageSeconds":1,"stripePlaces":0,"recordPlaces":0,"unhealed":0,"complete":true}';
const HREF = 'https://buy.stripe.com/test_standard_link';

function run(
  checkoutPrice: string,
  workshop = workshopWith({}),
  page?: string,
  tier?: string,
  followed: string[] = [],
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
            ? { status: 200, text: JSON.stringify({ kind: 'known', tier }) }
            : url.endsWith('/api/record/status')
              ? { status: 200, text: HEALTHY_RECORD }
              : { status: 200, text: workshop.title },
      ),
    readCheckout: (href) => {
      followed.push(href);
      return Promise.resolve({
        status: 200,
        finalUrl: 'https://checkout.stripe.com/c/pay/cs_test_1',
        bodyText: `${workshop.title} ${checkoutPrice} Pay`,
      });
    },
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
            : url.endsWith('/api/record/status')
              ? { status: 200, text: HEALTHY_RECORD }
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

it('follows the standard fallback only on a standard answer and checks that price', async () => {
  const page = `<a data-testid="buy-link" href="${HREF}_early">Buy</a><a data-testid="standard-fallback" href="${HREF}">Standard</a>`;
  const followed: string[] = [];
  expect(
    await run('$65.00', workshopWith({}), page, 'standard', followed),
  ).toEqual([]);
  expect(
    (await run('$50.00', workshopWith({}), page, 'standard', followed)).join(
      ' ',
    ),
  ).toContain('$65.00');
  expect(
    await run('$50.00', workshopWith({}), page, 'early', followed),
  ).toEqual([]);
  expect(followed).toEqual([HREF, HREF, `${HREF}_early`]);
  expect(await run('$65.00', workshopWith({}), undefined, 'standard')).toEqual(
    [],
  );
});
