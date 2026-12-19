import { readFileSync } from 'node:fs';
import { test, expect } from './fixtures';

interface WorkshopFile {
  slug: string;
  title: string;
  hosts: string[];
  price: number;
  start: { at: string };
  earlyBird?: { price: number };
  venue: { name: string };
}
const file = JSON.parse(
  readFileSync('src/content/workshops/beginner-heels-workshop.json', 'utf8'),
) as WorkshopFile;
if (file.earlyBird === undefined) {
  throw new Error('the workshop file needs an early bird for this page test');
}
const earlyPrice = file.earlyBird.price;
const [, , startDay = ''] = file.start.at.slice(0, 10).split('-');
const dayNumber = Number(startDay);
const suffix = { 1: 'st', 2: 'nd', 3: 'rd' }[dayNumber % 10] ?? 'th';
const dollars = (minorUnits: number) => `$${(minorUnits / 100).toFixed(2)}`;

function checkFacts() {
  test('shows the title, date, hosts, price and venue from the content file', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      file.title,
    );
    const main = page.getByRole('main');
    await expect(main).toContainText(`${String(dayNumber)}${suffix} Jan`);
    await expect(main).toContainText(file.hosts.join(' & '));
    await expect(main).toContainText(dollars(file.price));
    await expect(main).toContainText(dollars(earlyPrice));
    await expect(main).toContainText(file.venue.name);
  });

  test('the buy band leads with what the buyer pays today, the same as the pill and the checkout tier', async ({
    page,
  }) => {
    await page.goto('/');
    const today = page.getByTestId('price-today');
    await expect(today).toBeVisible();
    expect(
      await today.evaluate(
        (element) => element.parentElement?.firstElementChild === element,
      ),
      'the first thing in the band',
    ).toBe(true);
    const href = await page.getByTestId('buy-link-band').getAttribute('href');
    const tier = /tier=(early|standard)$/.exec(href ?? '')?.[1];
    const paid = dollars(tier === 'early' ? earlyPrice : file.price);
    await expect(today).toContainText(paid);
    await expect(page.getByTestId('buy-link')).toContainText(paid);
    await expect(page.getByTestId('workshop-price')).toBeVisible({
      visible: tier === 'early',
    });
  });

  test('both buy controls are plain links to the checkout', async ({
    page,
  }) => {
    await page.goto('/');
    const address = new RegExp(
      `^/offline/checkout/${file.slug}\\?tier=(early|standard)$`,
    );
    const hrefs: (string | null)[] = [];
    for (const id of ['buy-link', 'buy-link-band']) {
      const link = page.locator(`a[data-testid="${id}"]`);
      await expect(link).toHaveAttribute('href', address);
      hrefs.push(await link.getAttribute('href'));
    }
    expect(hrefs[0]).toBe(hrefs[1]);
  });
}

test.describe('front page', () => {
  checkFacts();

  test.describe('with JavaScript off', () => {
    test.use({ javaScriptEnabled: false });
    checkFacts();

    test('the buy link is usable and no video has started', async ({
      page,
    }) => {
      await page.goto('/');
      await expect(page.getByTestId('buy-link')).toBeVisible();
      const loaded = await page.evaluate(
        () =>
          [...document.querySelectorAll('video')].filter(
            (video) => video.readyState > 0,
          ).length,
      );
      expect(loaded).toBe(0);
    });
  });
});

test.describe('the intro video sound', () => {
  const state = (video: import('@playwright/test').Locator) =>
    video.evaluate((v: HTMLVideoElement) => ({
      muted: v.muted,
      volume: v.volume,
      paused: v.paused,
    }));

  test('is not muted, waits for a press, and has no sound button', async ({
    page,
  }) => {
    await page.goto('/');
    const video = page.getByTestId('intro-video');
    await video.scrollIntoViewIfNeeded();
    await expect(page.getByRole('button', { name: /sound/i })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /play|pause/i })).toHaveCount(
      0,
    );
    await expect(video).toHaveAttribute('controls', '');
    const before = await state(video);
    expect(before.muted).toBe(false);
    expect(before.volume).toBeGreaterThan(0);
    expect(before.paused).toBe(true);

    await page.mouse.click(2, 2);
    await video.evaluate((v: HTMLVideoElement) => v.play());
    const after = await state(video);
    expect(after.paused).toBe(false);
    expect(after.muted).toBe(false);
    expect(after.volume).toBeGreaterThan(0);
  });

  test('the background footage has no sound control and is muted', async ({
    page,
  }) => {
    await page.goto('/');
    const loudLoops = await page.evaluate(
      () =>
        [...document.querySelectorAll('video[data-loop]')].filter(
          (v) => !(v as HTMLVideoElement).muted,
        ).length,
    );
    expect(loudLoops).toBe(0);
  });

  test.describe('with reduced motion', () => {
    test.use({ reducedMotion: 'reduce' });

    test('it is paused and not muted', async ({ page }) => {
      await page.goto('/');
      const video = page.getByTestId('intro-video');
      await video.scrollIntoViewIfNeeded();
      const before = await state(video);
      expect(before.paused).toBe(true);
      expect(before.muted).toBe(false);
    });
  });
});

test.describe('the intro video with JavaScript off', () => {
  test.use({ javaScriptEnabled: false });

  test('keeps its native controls and is not muted', async ({ page }) => {
    const video = page.getByTestId('intro-video');
    await page.goto('/');
    await expect(video).toHaveAttribute('controls', '');
    await expect(video).not.toHaveAttribute('muted', /.*/);
  });
});
