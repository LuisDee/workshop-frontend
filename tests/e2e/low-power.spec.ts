import { test, expect } from './fixtures';

// A phone in Low Power Mode refuses video.play() until the visitor touches the
// page. The poster stays up, and the first touch starts the loop.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const state = { allowed: false, refused: 0, started: 0 };
    Object.assign(window, { lowPower: state });
    document.addEventListener(
      'pointerdown',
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
const read = (page: import('@playwright/test').Page) =>
  page.evaluate(() => (window as unknown as { lowPower: LowPower }).lowPower);

test('a refused loop shows the poster of both hosts, then starts on the first touch', async ({
  page,
}) => {
  await page.goto('/');
  const hero = page.getByTestId('hero-video');
  await expect(hero).toHaveAttribute('poster', '/media/film/hero.poster.jpg');
  await expect.poll(async () => (await read(page)).refused).toBeGreaterThan(0);
  expect((await read(page)).started).toBe(0);

  await page.mouse.click(5, 5);
  await expect.poll(async () => (await read(page)).started).toBeGreaterThan(0);
});
