import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';

// A phone in Low Power Mode refuses video.play() until a real tap. The poster
// stays up. A gesture that cannot unlock playback (a scroll) must not use up
// the retry: the next tap still starts the loop.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const state = { allowed: false, refused: 0, started: 0 };
    Object.assign(window, { lowPower: state });
    document.addEventListener(
      'click',
      () => {
        state.allowed = true;
      },
      true,
    );
    HTMLMediaElement.prototype.play = function play() {
      if (!state.allowed) {
        state.refused += 1;
        return Promise.reject(new DOMException('blocked', 'NotAllowedError'));
      }
      state.started += 1;
      return Promise.resolve();
    };
  });
});

interface LowPower {
  allowed: boolean;
  refused: number;
  started: number;
}
const read = (page: Page) =>
  page.evaluate(() => (window as unknown as { lowPower: LowPower }).lowPower);

test('a refused loop keeps its poster, survives a gesture that cannot unlock it, and starts on a tap', async ({
  page,
}) => {
  await page.goto('/');
  const hero = page.getByTestId('hero-video');
  await expect(hero).toHaveAttribute('poster', '/media/film/hero.poster.jpg');
  await expect(page.getByTestId('tickets-video')).toHaveAttribute(
    'poster',
    '/media/film/reel.poster.jpg',
  );
  await expect.poll(async () => (await read(page)).refused).toBeGreaterThan(0);

  const before = (await read(page)).refused;
  await page.evaluate(() => {
    document.dispatchEvent(new Event('touchend'));
  });
  await expect
    .poll(async () => (await read(page)).refused)
    .toBeGreaterThan(before);
  expect((await read(page)).started).toBe(0);

  await page.mouse.click(5, 5);
  await expect.poll(async () => (await read(page)).started).toBeGreaterThan(0);
});

test('a visitor who turns on reduced motion after a refusal stays on the poster', async ({
  page,
}) => {
  await page.goto('/');
  await expect.poll(async () => (await read(page)).refused).toBeGreaterThan(0);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(() => {
    (window as unknown as { lowPower: LowPower }).lowPower.allowed = true;
  });
  await page.mouse.click(5, 5);
  const after = await read(page);
  expect(after.allowed).toBe(true);
  expect(after.started).toBe(0);
});
