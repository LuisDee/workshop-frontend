import { readFileSync } from 'node:fs';
import { expectStepMiddle } from '../../src/lib/expect-timing';
import { test, expect } from './fixtures';

interface WorkshopFile {
  whatToExpect: string[];
}
const { whatToExpect: steps } = JSON.parse(
  readFileSync('src/content/workshops/beginner-heels-workshop.json', 'utf8'),
) as WorkshopFile;

const LAPTOPS = [
  { width: 1280, height: 640 },
  { width: 1512, height: 830 },
  { width: 1024, height: 768 },
];

for (const size of LAPTOPS) {
  test.describe(`laptop window ${String(size.width)}x${String(size.height)}`, () => {
    test.use({ viewport: size });

    test.beforeEach(({}, testInfo) => {
      test.skip(
        testInfo.project.name !== 'offline-desktop',
        'laptop windows are checked once, on the desktop project',
      );
    });

    test('nothing scrolls sideways, the price and buy link come early, every step is reachable in two window heights, and the page throws nothing', async ({
      page,
    }) => {
      const problems: string[] = [];
      page.on('pageerror', (error) => problems.push(error.message));
      page.on('console', (message) => {
        if (message.type() === 'error') problems.push(message.text());
      });
      await page.goto('/');
      await page.waitForFunction(() => window.__motion !== undefined);

      const sideways = await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      );
      expect(sideways, 'horizontal overflow in px').toBeLessThanOrEqual(0);

      for (const id of ['price-today', 'buy-link-band']) {
        const top = await page
          .getByTestId(id)
          .evaluate((element) => element.getBoundingClientRect().top + scrollY);
        expect(
          top,
          `${id} sits inside the first two window heights`,
        ).toBeLessThan(2 * size.height);
      }

      const track = page.getByTestId('expect-track');
      await expect(track).toHaveClass(/is-pinned/);
      const { top, height } = await track.evaluate((element) => ({
        top: element.getBoundingClientRect().top + scrollY,
        height: element.getBoundingClientRect().height,
      }));
      const room = height - size.height;
      expect(
        room,
        'pinned scroll distance of what to expect, in px',
      ).toBeLessThanOrEqual(2 * size.height);

      for (const [index, step] of steps.entries()) {
        const progress = expectStepMiddle(index, steps.length);
        await page.evaluate(
          (y) => {
            window.scrollTo(0, y);
          },
          top + room * progress,
        );
        const item = page
          .getByTestId('steps')
          .getByRole('listitem')
          .filter({ hasText: step });
        await expect
          .poll(
            () =>
              item.evaluate((element) => {
                const box = element.getBoundingClientRect();
                return (
                  Number(getComputedStyle(element).opacity) >= 0.99 &&
                  box.top >= 0 &&
                  box.bottom <= innerHeight
                );
              }),
            { message: `"${step}" is lit and on screen at its scroll point` },
          )
          .toBe(true);
      }
      for (const y of [
        top + room / 2,
        top + room,
        await page.evaluate(() => document.documentElement.scrollHeight),
      ]) {
        await page.evaluate((to) => {
          window.scrollTo(0, to);
        }, y);
        const wide = await page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        );
        expect(
          wide,
          `horizontal overflow at scroll ${String(y)}`,
        ).toBeLessThanOrEqual(0);
      }
      expect(problems).toEqual([]);
    });
  });
}

test('crossing 1024px both ways swaps the treatment without reloading the page', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'offline-desktop', 'checked once');
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => {
    if (
      message.type() === 'error' &&
      !message.text().includes('Failed to load resource')
    ) {
      problems.push(message.text());
    }
  });
  await page.goto('/');
  await page.waitForFunction(() => window.__motion !== undefined);
  await page.evaluate(() => {
    (window as unknown as { marker: string }).marker = 'same page';
  });
  const track = page.getByTestId('expect-track');
  const litSteps = () =>
    page.evaluate(
      () =>
        [...document.querySelectorAll('[data-step]')].filter(
          (step) => Number(getComputedStyle(step).opacity) >= 0.99,
        ).length,
    );
  const shownSteps = () =>
    page.evaluate(
      () =>
        [...document.querySelectorAll('[data-step]')].filter(
          (step) => getComputedStyle(step).visibility === 'visible',
        ).length,
    );
  await expect(track).toHaveClass(/is-rail/);

  await page.setViewportSize({ width: 800, height: 900 });
  await expect(track).not.toHaveClass(/is-rail/);
  await expect(track).toHaveClass(/is-pinned/);
  await expect.poll(litSteps, { message: 'one step, as on a phone' }).toBe(1);
  await expect.poll(shownSteps).toBe(1);

  await page.setViewportSize({ width: 1280, height: 640 });
  await expect(track).toHaveClass(/is-rail/);
  await expect.poll(shownSteps, { message: 'rail shows all six' }).toBe(6);
  const opacities = await page.evaluate(() =>
    [...document.querySelectorAll('[data-step]')].map((step) =>
      Number(getComputedStyle(step).opacity),
    ),
  );
  expect(opacities.filter((value) => value >= 0.99)).toHaveLength(1);
  expect(opacities.filter((value) => value < 0.9)).toHaveLength(
    opacities.length - 1,
  );
  expect(
    await page.evaluate(() => (window as unknown as { marker: string }).marker),
    'the page was not reloaded',
  ).toBe('same page');
  expect(problems).toEqual([]);
});
