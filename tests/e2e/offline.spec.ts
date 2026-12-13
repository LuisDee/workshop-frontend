import { test, expect } from './fixtures';

test('the page loads on the offline ports and attempts no outside request', async ({
  page,
  blockExternal,
}) => {
  await page.goto('/');
  const ports = await page.evaluate(() => ({
    payments: document.documentElement.dataset.payments,
    booking: document.documentElement.dataset.booking,
  }));
  expect(ports).toEqual({ payments: 'offline', booking: 'offline' });
  expect(blockExternal).toEqual([]);
});
