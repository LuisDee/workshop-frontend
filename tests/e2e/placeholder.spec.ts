import AxeBuilder from '@axe-core/playwright';
import { test, expect } from './fixtures';

test('placeholder page shows the heading and has no accessibility violations', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Workshop');
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});
