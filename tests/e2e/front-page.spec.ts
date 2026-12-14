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

  test('both buy controls are plain links to the checkout', async ({
    page,
  }) => {
    await page.goto('/');
    const address = new RegExp(
      `^/offline/checkout/${file.slug}\\?tier=(early|standard)$`,
    );
    const hrefs: (string | null)[] = [];
    for (const id of ['buy-link', 'buy-link-band']) {
      const link = page.getByTestId(id);
      await expect(link).toHaveJSProperty('tagName', 'A');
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
  test('starts muted, and the sound button toggles it from the keyboard', async ({
    page,
  }) => {
    await page.goto('/');
    const video = page.getByTestId('intro-video');
    const sound = page.getByRole('button', { name: /sound/i });
    await expect(sound).toHaveCount(1);
    await sound.scrollIntoViewIfNeeded();
    await expect(sound).toBeVisible();
    await expect(sound).toHaveAttribute('aria-pressed', 'false');
    await expect(sound).toHaveText('Sound on');
    expect(await video.evaluate((v: HTMLVideoElement) => v.muted)).toBe(true);

    await sound.focus();
    await expect(sound).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(sound).toHaveAttribute('aria-pressed', 'true');
    await expect(sound).toHaveText('Sound off');
    expect(await video.evaluate((v: HTMLVideoElement) => v.muted)).toBe(false);

    await page.keyboard.press('Space');
    await expect(sound).toHaveAttribute('aria-pressed', 'false');
    expect(await video.evaluate((v: HTMLVideoElement) => v.muted)).toBe(true);
  });

  test('the background footage has no sound control and is muted', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.getByRole('button', { name: /sound/i })).toHaveCount(1);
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

    test('it does not autoplay, and the button still works', async ({
      page,
    }) => {
      await page.goto('/');
      const video = page.getByTestId('intro-video');
      const sound = page.getByRole('button', { name: /sound/i });
      await sound.scrollIntoViewIfNeeded();
      expect(await video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(
        true,
      );
      await sound.focus();
      await page.keyboard.press('Enter');
      await expect(sound).toHaveAttribute('aria-pressed', 'true');
      expect(await video.evaluate((v: HTMLVideoElement) => v.muted)).toBe(
        false,
      );
    });
  });
});

test.describe('the intro video with JavaScript off', () => {
  test.use({ javaScriptEnabled: false });

  test('keeps its native controls and shows no dead sound button', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.getByTestId('intro-video')).toHaveAttribute(
      'controls',
      '',
    );
    await expect(page.getByRole('button', { name: /sound/i })).toBeHidden();
  });
});
