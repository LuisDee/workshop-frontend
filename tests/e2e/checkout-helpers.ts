import path from 'node:path';
import type { APIResponse, BrowserContext, Page } from '@playwright/test';
import { IPHONES, slugOf } from '../../scripts/phones.mjs';
import { loadWorkshops } from '../../src/lib/workshop-files';
import { desiredFrom } from '../../src/stripe/desired';
import { expect } from './fixtures';

export const RUNS_ON = [
  'offline-desktop',
  'firefox-desktop',
  `phone-${slugOf('iPhone 17')}`,
];
if (!IPHONES.includes('iPhone 17')) {
  throw new Error('the phone matrix has no iPhone 17');
}

const [first] = loadWorkshops(
  path.resolve(import.meta.dirname, '../../src/content/workshops'),
);
if (first?.earlyBird === undefined) {
  throw new Error('the workshop file needs an early bird for these journeys');
}
export const workshop = first;

export function site(baseURL: string | undefined): string {
  if (baseURL === undefined) throw new Error('the fixture gives no baseURL');
  return baseURL;
}

export interface Control {
  places: { limit: number; count: number; active: boolean };
  sessions: { id: string; state: string }[];
  charges: { sessionId: string; amount: number; tier: string }[];
  now: number;
}

export async function control(page: Page, action?: object): Promise<Control> {
  const response: APIResponse =
    action === undefined
      ? await page.request.get('/offline/checkout-control')
      : await page.request.post('/offline/checkout-control', { data: action });
  expect(response.ok()).toBe(true);
  return (await response.json()) as Control;
}

export async function choosePath(
  context: BrowserContext,
  baseURL: string | undefined,
  value: string,
) {
  await context.addCookies([
    { name: 'offline_checkout_path', value, url: site(baseURL) },
  ]);
}

export const redirectPrefix = (baseURL: string | undefined) =>
  desiredFrom(workshop, site(baseURL)).link.redirectUrl.replace(
    '{CHECKOUT_SESSION_ID}',
    '',
  );
