import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import {
  control,
  checkoutPathOf,
  sell,
  workshop,
  runJob,
} from './checkout-helpers';
import { formatPrice, formatPriceShort } from '../../src/lib/price';

const deadline = (workshop.earlyBird?.deadline.epoch ?? 0) * 1000;
const standard = formatPriceShort(workshop.price, workshop.currency);
const availability = '**/offline/availability/*';

async function expectStandard(page: Page) {
  await expect(page.getByTestId('price-today')).toHaveAttribute(
    'data-tier',
    'standard',
  );
  await expect(page.getByTestId('price-today')).toHaveText(
    `${standard} ${workshop.currency}`,
  );
  await expect(page.getByTestId('sale-note')).toHaveText(
    `${standard} a ticket`,
  );
  await expect(page.getByTestId('buy-link')).toHaveAttribute(
    'href',
    checkoutPathOf('standard'),
  );
  await expect(page.getByTestId('buy-link-ticket')).toHaveAttribute(
    'href',
    checkoutPathOf('standard'),
  );
  await expect(page.getByTestId('standard-fallback')).toBeHidden();
  await expect(page.getByRole('main')).not.toContainText(
    /\d+ places? (left|sold)/i,
  );
}

test('a fresh page and a restored tab switch both Buy links when the last early ticket sells', async ({
  page,
  context,
}) => {
  await control(page, { action: 'reset', earlyPlaces: 2 });
  await sell(page, 1);
  await page.goto('/');
  await expect(page.getByTestId('availability')).toHaveAttribute(
    'data-state',
    'left',
  );
  await expect(page.getByTestId('standard-fallback')).toBeHidden();
  const buyer = await context.newPage();
  await buyer.goto(checkoutPathOf('early'));
  await buyer.getByRole('button', { name: /^Pay / }).click();
  await buyer.waitForURL('**/thanks/**');
  await page.evaluate(() =>
    window.dispatchEvent(
      new PageTransitionEvent('pageshow', { persisted: true }),
    ),
  );
  await expectStandard(page);
  await page.reload();
  await expectStandard(page);
  await page.getByTestId('buy-link-ticket').click();
  await expect(page.getByTestId('amount')).toHaveText(
    formatPrice(workshop.price, workshop.currency),
  );
  await page.getByRole('button', { name: /^Pay / }).click();
  await page.waitForURL('**/thanks/**');
  expect((await control(page)).charges.map((c) => c.tier)).toEqual([
    'early',
    'standard',
  ]);
});

test('the clock switches both Buy links even during an availability outage', async ({
  page,
}) => {
  await page.clock.install({ time: new Date(deadline - 30000) });
  await page.route(availability, (route) => route.abort());
  await page.goto('/');
  await expect(page.getByTestId('standard-fallback')).toBeVisible();
  await page.clock.fastForward(31000);
  await expectStandard(page);
  await expect(page.getByTestId('workshop-early-bird')).toHaveText(
    'Early bird has sold out.',
  );
});

test('an unknown answer restores the fallback and keeps the last price until the deadline', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByTestId('standard-fallback')).toBeHidden();
  await page.route(availability, (route) =>
    route.fulfill({ json: { kind: 'unknown' } }),
  );
  await page.evaluate(() =>
    document.dispatchEvent(new Event('visibilitychange')),
  );
  await expect(page.getByTestId('standard-fallback')).toBeVisible();
  await expect(page.getByTestId('buy-link')).toHaveAttribute(
    'href',
    checkoutPathOf('early'),
  );
});

test.describe('without script', () => {
  test.use({ javaScriptEnabled: false });

  test('a priced standard route stays usable after early closes', async ({
    page,
  }) => {
    await control(page, { action: 'reset', earlyPlaces: 2 });
    await sell(page, 2);
    await runJob(page);
    await page.goto('/');
    const fallback = page.getByTestId('standard-fallback');
    await expect(fallback).toBeVisible();
    await expect(fallback).toHaveText(`buy a standard ticket for ${standard}`);
    await fallback.click();
    await expect(page.getByTestId('tier')).toHaveText('(standard price)');
  });
});

async function refresh(page: Page) {
  const response = page.waitForResponse(availability);
  await page.evaluate(() =>
    document.dispatchEvent(new Event('visibilitychange')),
  );
  await (await response).finished();
  await page.evaluate(() =>
    fetch(location.href, { cache: 'no-store' }).then(() => undefined),
  );
}

function answer(tier: 'early' | 'standard', at: number) {
  return {
    kind: 'known',
    tier,
    count: 1,
    left: 2,
    limit: 3,
    soldOut: false,
    readAt: new Date(at).toISOString(),
  };
}

for (const skew of [-6000, 35000]) {
  test(`a full early allocation switches both links with the clock off by ${String(skew)} ms`, async ({
    page,
  }) => {
    await control(page, { action: 'reset', earlyPlaces: 2 });
    await sell(page, 2);
    await runJob(page);
    await page.clock.install({ time: new Date(Date.now() + skew) });
    await page.goto('/');
    await expect(page.getByTestId('availability')).toHaveAttribute(
      'data-read',
      'true',
    );
    await expectStandard(page);
    await page.getByTestId('buy-link').click();
    await expect(page.getByTestId('tier')).toHaveText('(standard price)');
  });
}

test('a 29.5 s old answer still selects standard after 700 ms in transit', async ({
  page,
}) => {
  const now = Date.now();
  await page.clock.install({ time: new Date(now) });
  await page.route(availability, async (route) => {
    await page.clock.fastForward(700);
    await route.fulfill({ json: answer('standard', now - 29_500) });
  });
  await page.goto('/');
  await expectStandard(page);
  await expect(page.getByTestId('availability')).toHaveAttribute(
    'data-state',
    'limited',
  );
});

test('a skewed read still outranks a cached earlier tier', async ({ page }) => {
  const now = Date.now();
  const answers = [answer('standard', now + 10_000), answer('early', now)];
  await page.route(availability, (route) =>
    route.fulfill({ json: answers.shift() }),
  );
  await page.goto('/');
  await expectStandard(page);
  await refresh(page);
  await expectStandard(page);
  await expect(page.getByTestId('availability')).toHaveAttribute(
    'data-state',
    'limited',
  );
});

test('a known answer without a tier keeps the current ticket and hides the fallback', async ({
  page,
}) => {
  await page.route(availability, (route) =>
    route.fulfill({
      json: { ...answer('early', Date.now()), tier: undefined },
    }),
  );
  await page.goto('/');
  await expect(page.getByTestId('availability')).toHaveAttribute(
    'data-state',
    'left',
  );
  await expect(page.getByTestId('price-today')).toHaveAttribute(
    'data-tier',
    'early',
  );
  await expect(page.getByTestId('standard-fallback')).toBeHidden();
});

test('expiring the line after 30 seconds keeps the early fallback hidden', async ({
  page,
}) => {
  await page.clock.install({ time: new Date() });
  await page.goto('/');
  const line = page.getByTestId('availability');
  await expect(line).toHaveAttribute('data-state', 'left');
  await expect(page.getByTestId('standard-fallback')).toBeHidden();
  await page.clock.fastForward(31_000);
  await expect(line).toHaveAttribute('data-state', 'limited');
  await expect(page.getByTestId('standard-fallback')).toBeHidden();
  await expect(page.getByTestId('price-today')).toHaveAttribute(
    'data-tier',
    'early',
  );
});

test('total sellout selects standard until early becomes available again', async ({
  page,
}) => {
  await control(page, { action: 'reset', earlyPlaces: 2 });
  await sell(page, 2);
  await runJob(page);
  await sell(page, workshop.capacity - 2, 'standard');
  await page.goto('/');
  await expect(page.getByTestId('availability')).toHaveText('Sold out');
  await expectStandard(page);
  await control(page, { action: 'reset' });
  await page.evaluate(() =>
    document.dispatchEvent(new Event('visibilitychange')),
  );
  await expect(page.getByTestId('availability')).toHaveAttribute(
    'data-state',
    'left',
  );
  await expect(page.getByTestId('price-today')).toHaveAttribute(
    'data-tier',
    'early',
  );
  for (const id of ['buy-link', 'buy-link-ticket']) {
    await expect(page.getByTestId(id)).toHaveAttribute(
      'href',
      checkoutPathOf('early'),
    );
  }
  await expect(page.getByTestId('standard-fallback')).toBeHidden();
});

test('a newer offer survives an older cached answer and a failed read', async ({
  page,
}) => {
  const now = Date.now();
  const answers = [
    answer('standard', now),
    answer('early', now - 10000),
    { kind: 'unknown' },
  ];
  await page.route(availability, (route) =>
    route.fulfill({ json: answers.shift() }),
  );
  await page.goto('/');
  await expectStandard(page);
  for (const state of ['left', 'limited']) {
    await refresh(page);
    await expect(page.getByTestId('availability')).toHaveAttribute(
      'data-state',
      state,
    );
    await expectStandard(page);
  }
});

test('the last place can move back to early when the reserve is released', async ({
  page,
}) => {
  await control(page, { action: 'reset', earlyPlaces: workshop.capacity });
  await sell(page, workshop.capacity - 1);
  await page.goto('/');
  await expectStandard(page);
  await runJob(page);
  await page.evaluate(() =>
    document.dispatchEvent(new Event('visibilitychange')),
  );
  await expect(page.getByTestId('buy-link-ticket')).toHaveAttribute(
    'href',
    checkoutPathOf('early'),
  );
  await expect(page.getByTestId('buy-link')).toHaveAttribute(
    'href',
    checkoutPathOf('early'),
  );
  await expect(page.getByTestId('price-today')).toHaveAttribute(
    'data-tier',
    'early',
  );
});

test('an answer that arrives after a newer read started survives that read failing', async ({
  page,
}) => {
  await control(page, { action: 'reset', earlyPlaces: 2 });
  await sell(page, 2);
  await runJob(page);
  const release: (() => void)[] = [];
  await page.route(availability, async (route) => {
    const first = release.length === 0;
    await new Promise<void>((resolve) => release.push(resolve));
    await (first ? route.continue() : route.abort());
  });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect.poll(() => release.length).toBe(1);
  await page.evaluate(() =>
    document.dispatchEvent(new Event('visibilitychange')),
  );
  await expect.poll(() => release.length).toBe(2);
  const slow = page.waitForResponse(availability);
  release[0]?.();
  await (await slow).finished();
  const failed = page.waitForEvent('requestfailed');
  release[1]?.();
  await failed;
  await expectStandard(page);
});

test('an older read that fails late does not bring the fallback back', async ({
  page,
}) => {
  await control(page, { action: 'reset', earlyPlaces: 2 });
  const release: (() => void)[] = [];
  let asked = 0;
  await page.route(availability, async (route) => {
    asked += 1;
    if (asked > 1) return route.continue();
    await new Promise<void>((resolve) => release.push(resolve));
    await route.abort();
  });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect.poll(() => release.length).toBe(1);
  await page.evaluate(() =>
    document.dispatchEvent(new Event('visibilitychange')),
  );
  await expect(page.getByTestId('standard-fallback')).toBeHidden();
  const reported = page.waitForRequest('**/api/client-error');
  release[0]?.();
  await reported;
  await expect(page.getByTestId('standard-fallback')).toBeHidden();
  await expect(page.getByTestId('availability')).toHaveAttribute(
    'data-state',
    'left',
  );
});
