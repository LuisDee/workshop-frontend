import { test, expect } from './fixtures';

const APPLE = 'Apple Computer, Inc.';
const GOOGLE = 'Google Inc.';
const NONE = '';

const VENDOR_BY_PROJECT: Record<string, string> = {
  'offline-desktop': GOOGLE,
  'firefox-desktop': NONE,
  'phone-iphone-17e': APPLE,
  'phone-iphone-17e-in-app': APPLE,
  'phone-iphone-17': APPLE,
  'phone-iphone-17-in-app': APPLE,
  'phone-iphone-17-pro-max': APPLE,
  'phone-iphone-17-pro-max-in-app': APPLE,
  'phone-galaxy-s24': GOOGLE,
};

test('each project runs the engine it is named for', async ({ page }, info) => {
  await page.goto('/');
  const vendor = await page.evaluate(() => navigator.vendor);
  expect(vendor).toBe(VENDOR_BY_PROJECT[info.project.name]);
});
