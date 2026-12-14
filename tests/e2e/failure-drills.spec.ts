import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { RUNS_ON, workshop } from './checkout-helpers';
import {
  emptySections,
  holdEveryRequest,
  blankSectionsInView,
  lastSectionShows,
  saveFilmstrip,
  scrollTo,
  undo,
  type Drill,
} from './drill-helpers';

test.beforeEach(({}, info) => {
  test.skip(
    !RUNS_ON.includes(info.project.name),
    'the drills run on the desktop and one WebKit phone only',
  );
});

const { slug, title } = workshop;
const checkoutPath = `/offline/checkout/${slug}`;
const tieredCheckout = new RegExp(`^${checkoutPath}\\?tier=(early|standard)$`);

const DELAY_MS = 1500;
const THREE_G = {
  offline: false,
  downloadThroughput: (1.6 * 1024 * 1024) / 8,
  uploadThroughput: (750 * 1024) / 8,
  latency: 750,
};

const DRILLS: Drill[] = [
  {
    name: 'gsap blocked',
    async arrange(page) {
      await page.route('**/_astro/*.js', async (route) => {
        const response = await route.fetch();
        const body = await response.text();
        return /ScrollTrigger|gsap/.test(body)
          ? route.abort('blockedbyclient')
          : route.fulfill({ response, body });
      });
      await page.goto('/');
    },
  },
  {
    name: 'video blocked',
    async arrange(page) {
      await page.route('**/*.{mp4,webm}', (route) =>
        route.abort('blockedbyclient'),
      );
      await page.route('**/*', (route) =>
        route.request().resourceType() === 'media'
          ? route.abort('blockedbyclient')
          : route.fallback(),
      );
      await page.goto('/');
    },
  },
  {
    name: 'fonts blocked',
    async arrange(page) {
      await page.route('**/*.{woff,woff2}', (route) =>
        route.abort('blockedbyclient'),
      );
      await page.route('**/*', (route) =>
        route.request().resourceType() === 'font'
          ? route.abort('blockedbyclient')
          : route.fallback(),
      );
      await page.goto('/');
    },
  },
  {
    name: 'offline after load',
    async arrange(page, context) {
      await page.goto('/');
      await context.setOffline(true);
    },
    async restore(context) {
      await context.setOffline(false);
    },
  },
  {
    name: 'slow 3G, chromium throttle at 1.6 Mbps and 750 ms',
    only: 'chromium',
    async arrange(page, context) {
      const cdp = await context.newCDPSession(page);
      await cdp.send('Network.enable');
      await cdp.send('Network.emulateNetworkConditions', THREE_G);
      await page.goto('/');
    },
  },
  {
    name: 'slow 3G, webkit route that holds every request 1.5 s',
    only: 'webkit',
    async arrange(page) {
      await holdEveryRequest(page, DELAY_MS);
      await page.goto('/');
    },
  },
];

async function survives(page: Page) {
  const link = page.getByTestId('buy-link');
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute('href', tieredCheckout);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
  expect(await emptySections(page), 'sections with no height').toEqual([]);
  for (const progress of [0, 0.25, 0.5, 0.75, 1]) {
    await scrollTo(page, progress);
    await expect
      .poll(() => blankSectionsInView(page), {
        message: `no section on screen is blank at ${String(progress)}`,
      })
      .toEqual([]);
  }
  await scrollTo(page, 1);
  await expect
    .poll(() => page.evaluate(() => window.scrollY), {
      message: 'the page scrolls',
    })
    .toBeGreaterThan(0);
  await expect
    .poll(() => lastSectionShows(page), {
      message: 'the last section is reachable',
    })
    .toBe(true);
  await scrollTo(page, 0);
}

for (const drill of DRILLS) {
  test(`${drill.name}: the buy link, the content and the scroll survive`, async ({
    page,
    context,
    browser,
    browserName,
  }, info) => {
    test.skip(
      drill.only !== undefined && drill.only !== browserName,
      'this drill needs the other engine',
    );
    await drill.arrange(page, context);
    await survives(page);
    await saveFilmstrip(
      browser,
      page,
      `${drill.name.split(',')[0] ?? drill.name}-${info.project.name}`.replaceAll(
        ' ',
        '-',
      ),
    );
    await undo(drill, context);
    await page.getByTestId('buy-link').click();
    await expect(page).toHaveURL(
      new RegExp(`${checkoutPath}\\?tier=(early|standard)$`),
    );
    await expect(page.getByRole('main')).toBeVisible();
  });
}
