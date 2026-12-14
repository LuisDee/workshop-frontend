import { formatPrice } from '../../src/lib/price';
import { test, expect } from './fixtures';
import { EARLY_ENDED_MESSAGE } from '../../src/stripe/desired';
import {
  RUNS_ON,
  checkoutPathOf,
  choosePath,
  control,
  leaveOneEarlyPlace,
  redirectPrefix,
  runJob,
  sell,
  site,
  workshop,
} from './checkout-helpers';

test.beforeEach(({}, info) => {
  test.skip(
    !RUNS_ON.includes(info.project.name),
    'the checkout journeys run on the two desktops and one WebKit phone only',
  );
});

const { price, currency, capacity } = workshop;
const early = workshop.earlyBird;
if (early === undefined) throw new Error('the workshop needs an early bird');
const deadline = early.deadline.epoch;
const checkoutPath = checkoutPathOf('early');
const standardPath = checkoutPathOf('standard');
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
  expect(state.places.sold).toBe(1);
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
  expect(state.places.sold).toBe(0);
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
  expect(state.places.sold).toBe(0);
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
  await leaveOneEarlyPlace(page);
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
  const state = await control(page);
  expect(state.charges).toHaveLength(1);
  expect(state.places).toEqual({ capacity, sold: capacity, left: 0 });
  await page.goto(standardPath);
  await expect(page.getByRole('main')).toHaveAttribute(
    'data-screen',
    'sold-out',
  );
  await expect(page.getByText(`${workshop.title} is sold out.`)).toBeVisible();
  await expect(page.getByRole('button')).toHaveCount(0);
});

test('each link charges its own price and the page says which tier it is', async ({
  page,
}) => {
  await page.goto(checkoutPath);
  await expect(page.getByTestId('amount')).toHaveText(earlyText);
  await expect(page.getByTestId('tier')).toHaveText('(early price)');
  await page.goto(standardPath);
  await expect(page.getByTestId('amount')).toHaveText(standard);
  await expect(page.getByTestId('tier')).toHaveText('(standard price)');
});

test('a link that names no tier is the standard link', async ({ page }) => {
  await page.goto(`/offline/checkout/${workshop.slug}`);
  await expect(page.getByTestId('amount')).toHaveText(standard);
});

test('the early link takes the last early second and refuses the first second after it', async ({
  page,
}) => {
  await control(page, { action: 'setNow', epoch: deadline });
  await runJob(page);
  await page.goto(checkoutPath);
  await expect(page.getByTestId('amount')).toHaveText(earlyText);
  await page.getByRole('button', { name: /^Pay / }).click();
  await expect(page).toHaveURL(/\/thanks\//);
  expect((await control(page)).charges.map((c) => [c.amount, c.tier])).toEqual([
    [early.price, 'early'],
  ]);
  await control(page, { action: 'reset' });
  await control(page, { action: 'setNow', epoch: deadline + 1 });
  await runJob(page);
  await page.goto(checkoutPath);
  await expect(page.getByRole('main')).toHaveAttribute(
    'data-screen',
    'sold-out',
  );
  await expect(page.getByText(EARLY_ENDED_MESSAGE)).toBeVisible();
  await expect(page.getByRole('button')).toHaveCount(0);
  await page.goto(standardPath);
  await expect(page.getByTestId('amount')).toHaveText(standard);
  await page.getByRole('button', { name: /^Pay / }).click();
  await expect(page).toHaveURL(/\/thanks\//);
  expect((await control(page)).charges.map((c) => [c.amount, c.tier])).toEqual([
    [price, 'standard'],
  ]);
});

test('a buyer who opened the early link before the cut-off is refused after it', async ({
  page,
}) => {
  await control(page, { action: 'setNow', epoch: deadline - 60 });
  await runJob(page);
  await page.goto(checkoutPath);
  await expect(page.getByTestId('amount')).toHaveText(earlyText);
  await control(page, { action: 'setNow', epoch: deadline + 60 });
  await runJob(page);
  await page.getByRole('button', { name: /^Pay / }).click();
  await expect(page.getByRole('main')).toHaveAttribute(
    'data-screen',
    'sold-out',
  );
  await expect(page.getByText(EARLY_ENDED_MESSAGE)).toBeVisible();
  expect((await control(page)).charges).toEqual([]);
});

test('one pool: sales on either link are counted against the same capacity', async ({
  page,
}) => {
  await sell(page, 3, 'early');
  await sell(page, 1, 'standard');
  expect((await control(page)).places).toEqual({
    capacity,
    sold: 4,
    left: capacity - 4,
  });
});
