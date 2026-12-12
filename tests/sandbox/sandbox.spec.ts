import { test, expect } from '../e2e/fixtures';

test.skip(
  process.env.E2E_SANDBOX !== '1',
  'sandbox runs only with E2E_SANDBOX=1',
);

test('sandbox shows the heading', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Workshop');
});
