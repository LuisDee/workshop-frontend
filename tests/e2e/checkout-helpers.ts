import path from 'node:path';
import type { APIResponse, BrowserContext, Page } from '@playwright/test';
import { IPHONES, slugOf } from '../../scripts/phones.mjs';
import { loadWorkshops } from '../../src/lib/workshop-files';
import { desiredFrom, tierOf } from '../../src/stripe/desired';
import type { Tier } from '../../src/stripe/model';
import { expect } from './fixtures';

export const RUNS_ON = ['offline-desktop', `phone-${slugOf('iPhone 17')}`];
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

export interface LinkState {
  limit: number | null;
  count: number;
  active: boolean;
}

export interface Control {
  places: { capacity: number; sold: number; left: number };
  links: Partial<Record<Tier, LinkState>>;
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

export const checkoutPath = `/offline/checkout/${workshop.slug}`;
export const checkoutPathOf = (tier: Tier) => `${checkoutPath}?tier=${tier}`;

export const redirectPrefix = (baseURL: string | undefined) =>
  (
    tierOf(desiredFrom(workshop, site(baseURL), new Date()), 'standard')?.link
      .redirectUrl ?? ''
  ).replace('{CHECKOUT_SESSION_ID}', '');

/** Sell places on one link, as buyers who already paid. */
export const sell = (page: Page, places: number, tier: Tier = 'early') =>
  control(page, { action: 'sell', places, tier });

/** Run the cut-off job once, at the fake clock. */
export const runJob = (page: Page) => control(page, { action: 'sync' });

/** Leave exactly one place, on the early link: 48 early and 1 standard sold. */
export async function leaveOneEarlyPlace(page: Page) {
  await sell(page, workshop.capacity - 2, 'early');
  await sell(page, 1, 'standard');
}
