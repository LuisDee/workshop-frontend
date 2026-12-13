import { test, expect } from './fixtures';

test('the title is fully visible and uncovered at load', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeFullyVisible();
});

test('the buy link is fully visible and uncovered at load', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByTestId('buy-link')).toBeFullyVisible();
});

test('the page does not scroll sideways at the width the project sets', async ({
  page,
  viewport,
}) => {
  await page.goto('/');
  const width = viewport?.width ?? 0;
  const reach = await page.evaluate(() => ({
    page: document.documentElement.scrollWidth,
    title: document.querySelector('h1')?.getBoundingClientRect().right ?? 0,
    buy:
      document
        .querySelector('[data-testid="buy-link"]')
        ?.getBoundingClientRect().right ?? 0,
  }));
  expect(reach.page).toBeLessThanOrEqual(width);
  expect(reach.title).toBeLessThanOrEqual(width);
  expect(reach.buy).toBeLessThanOrEqual(width);
});
