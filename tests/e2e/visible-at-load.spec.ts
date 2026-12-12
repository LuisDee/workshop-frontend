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
