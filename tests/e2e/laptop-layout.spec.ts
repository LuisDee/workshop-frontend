import { readFileSync } from 'node:fs';
import { test, expect } from './fixtures';
import { scanSteps } from './expect-helpers';

interface WorkshopFile {
  whatToExpect: { title: string }[];
}
const { whatToExpect: steps } = JSON.parse(
  readFileSync('src/content/workshops/beginner-heels-workshop.json', 'utf8'),
) as WorkshopFile;

const LAPTOPS = [
  { width: 1280, height: 640 },
  { width: 1512, height: 830 },
  { width: 1024, height: 768 },
];

const sideways = () =>
  document.documentElement.scrollWidth -
  document.documentElement.clientWidth +
  [...document.querySelectorAll('main *, footer *')].filter(
    (element) => element.getBoundingClientRect().right > innerWidth + 1,
  ).length;

for (const size of LAPTOPS) {
  test.describe(`laptop window ${String(size.width)}x${String(size.height)}`, () => {
    test.use({ viewport: size });

    test.beforeEach(({}, testInfo) => {
      test.skip(
        testInfo.project.name !== 'offline-desktop',
        'laptop windows are checked once, on the desktop project',
      );
    });

    test('nothing scrolls sideways, the buy link is in the first window, every step is lit near 40% down, and the page throws nothing', async ({
      page,
    }) => {
      const problems: string[] = [];
      page.on('pageerror', (error) => problems.push(error.message));
      page.on('console', (message) => {
        if (message.type() === 'error') problems.push(message.text());
      });
      await page.goto('/');
      await page.waitForFunction(() => window.__motion !== undefined);
      await page.evaluate(() =>
        Promise.all(
          document.getAnimations().map((animation) => animation.finished),
        ),
      );

      expect(
        await page.evaluate(sideways),
        'sideways reach',
      ).toBeLessThanOrEqual(0);
      await expect(page.getByTestId('buy-link')).toBeInViewport();

      const scans = await scanSteps(page);
      for (const [index, scan] of scans.entries()) {
        const name = steps[index]?.title ?? String(index);
        expect(scan.lit.length, `"${name}" is lit somewhere`).toBeGreaterThan(
          0,
        );
        for (const at of scan.lit) {
          expect(
            Math.abs(at - 0.4),
            `"${name}" at ${at.toFixed(2)}`,
          ).toBeLessThanOrEqual(0.07);
        }
      }
      for (const y of [
        0,
        await page.evaluate(() => document.documentElement.scrollHeight / 2),
        await page.evaluate(() => document.documentElement.scrollHeight),
      ]) {
        await page.evaluate((to) => {
          window.scrollTo(0, to);
        }, y);
        expect(
          await page.evaluate(sideways),
          `sideways reach at scroll ${String(y)}`,
        ).toBeLessThanOrEqual(0);
      }
      expect(problems).toEqual([]);
    });
  });
}

test('crossing 1024px both ways keeps every step reachable without reloading the page', async ({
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
  for (const size of [
    { width: 800, height: 900 },
    { width: 1280, height: 640 },
  ]) {
    await page.setViewportSize(size);
    const scans = await scanSteps(page);
    for (const [index, scan] of scans.entries()) {
      expect(
        scan.lit.length,
        `step ${String(index + 1)} is lit at ${String(size.width)} wide`,
      ).toBeGreaterThan(0);
    }
  }
  expect(
    await page.evaluate(() => (window as unknown as { marker: string }).marker),
    'the page was not reloaded',
  ).toBe('same page');
  expect(problems).toEqual([]);
});
