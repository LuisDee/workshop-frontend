import { formatPrice } from '../../src/lib/price';
import { test, expect } from './fixtures';
import {
  RUNS_ON,
  choosePath,
  control,
  redirectPrefix,
  site,
  workshop,
} from './checkout-helpers';

test.beforeEach(({}, info) => {
  test.skip(
    !RUNS_ON.includes(info.project.name),
    'the checkout journeys run on the two desktops and one WebKit phone only',
  );
});

const { slug, price, currency, capacity } = workshop;
const early = workshop.earlyBird;
if (early === undefined) throw new Error('the workshop needs an early bird');
const deadline = early.deadline.epoch;
const checkoutPath = `/offline/checkout/${slug}`;
const standard = formatPrice(price, currency);
const earlyText = formatPrice(early.price, currency);

test('a browser navigation to the checkout shows the checkout, not the 404 page', async ({
  page,
}) => {
  const response = await page.goto(checkoutPath);
  expect(response?.status()).toBe(200);
  await expect(page.getByRole('main')).toHaveAttribute('data-screen', 'pay');
  await expect(page.getByText('Page not found')).toHaveCount(0);
});

test('success: paying lands on the redirect URL the Payment Link is made with', async ({
  page,
  baseURL,
}) => {
  await page.goto(checkoutPath);
  await expect(page.getByRole('main')).toHaveAttribute('data-screen', 'pay');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    workshop.title,
  );
  await page.getByRole('button', { name: /^Pay / }).click();
  await page.waitForURL((url) => url.href.startsWith(redirectPrefix(baseURL)));
  const state = await control(page);
  expect(state.charges).toHaveLength(1);
  expect(state.places.count).toBe(1);
  expect(page.url()).toBe(
    `${redirectPrefix(baseURL)}${state.charges[0]?.sessionId ?? ''}`,
  );
});

test('declined card: the message shows, the form stays and nothing is charged', async ({
  page,
  context,
  baseURL,
}) => {
  await choosePath(context, baseURL, 'decline');
  await page.goto(checkoutPath);
  await page.getByRole('button', { name: /^Pay / }).click();
  await expect(page.getByRole('main')).toHaveAttribute(
    'data-screen',
    'declined',
  );
  await expect(page.getByRole('alert')).toContainText('declined');
  await expect(page.getByRole('button', { name: /^Pay / })).toBeVisible();
  const state = await control(page);
  expect(state.charges).toEqual([]);
  expect(state.places.count).toBe(0);
});

test('cancel by going back returns to the page before and charges nothing', async ({
  page,
  baseURL,
}) => {
  await page.goto('/');
  await page.goto(checkoutPath);
  await expect(page.getByRole('main')).toHaveAttribute('data-screen', 'pay');
  await page.goBack();
  await expect(page).toHaveURL(`${site(baseURL)}/`);
  const state = await control(page);
  expect(state.charges).toEqual([]);
  expect(state.places.count).toBe(0);
});

test('cancel by the Back link returns to the page the buyer came from', async ({
  page,
  baseURL,
}) => {
  await page.goto(checkoutPath, { referer: `${site(baseURL)}/` });
  await page.getByTestId('back').click();
  await expect(page).toHaveURL(`${site(baseURL)}/`);
  expect((await control(page)).charges).toEqual([]);
});

test('the Back link never leaves the site', async ({ page }) => {
  await page.goto(checkoutPath, { referer: 'https://elsewhere.example/page' });
  await expect(page.getByTestId('back')).toHaveAttribute('href', '/');
});

test('expired session: the message shows and there is no way to pay', async ({
  page,
  context,
  baseURL,
}) => {
  await choosePath(context, baseURL, 'expired');
  await page.goto(checkoutPath);
  await expect(page.getByRole('main')).toHaveAttribute(
    'data-screen',
    'expired',
  );
  await expect(page.getByRole('button')).toHaveCount(0);
  expect((await control(page)).charges).toEqual([]);
});

test('an unknown path is refused', async ({ page, context, baseURL }) => {
  await choosePath(context, baseURL, 'teleport');
  const response = await page.goto(checkoutPath);
  expect(response?.status()).toBe(400);
});

test('sold out: the last place sells once and the next payer sees the inactive message', async ({
  page,
}) => {
  await control(page, { action: 'sell', places: capacity - 1 });
  const other = await page.context().newPage();
  await page.goto(checkoutPath);
  await other.goto(checkoutPath);
  await page.getByRole('button', { name: /^Pay / }).click();
  await expect(page).toHaveURL(/\/thanks\//);
  await other.getByRole('button', { name: /^Pay / }).click();
  await expect(other.getByRole('main')).toHaveAttribute(
    'data-screen',
    'sold-out',
  );
  await expect(other.getByText(`${workshop.title} is sold out.`)).toBeVisible();
  const state = await control(page);
  expect(state.charges).toHaveLength(1);
  expect(state.places).toEqual({
    limit: capacity,
    count: capacity,
    active: false,
  });
  await page.goto(checkoutPath);
  await expect(page.getByRole('main')).toHaveAttribute(
    'data-screen',
    'sold-out',
  );
  await expect(page.getByRole('button')).toHaveCount(0);
});

test('early price shows before the deadline and a page loaded then charges standard after it', async ({
  page,
}) => {
  await control(page, { action: 'setNow', epoch: deadline - 60 });
  await page.goto(checkoutPath);
  await expect(page.getByTestId('amount')).toHaveText(earlyText);
  await control(page, { action: 'setNow', epoch: deadline + 60 });
  await page.getByRole('button', { name: /^Pay / }).click();
  await expect(page).toHaveURL(/\/thanks\//);
  const state = await control(page);
  expect(state.charges.map((c) => [c.amount, c.tier])).toEqual([
    [price, 'standard'],
  ]);
  await control(page, { action: 'reset' });
  await page.goto(checkoutPath);
  await expect(page.getByTestId('amount')).toHaveText(earlyText);
  await control(page, { action: 'setNow', epoch: deadline });
  await page.goto(checkoutPath);
  await expect(page.getByTestId('amount')).toHaveText(standard);
});
