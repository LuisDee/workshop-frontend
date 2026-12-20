import { readFileSync } from 'node:fs';
import { test, expect } from './fixtures';
import { progressOfStep, scanSteps, stepTitled } from './expect-helpers';

interface WorkshopFile {
  whatToExpect: { title: string; description: string }[];
}
const { whatToExpect: steps } = JSON.parse(
  readFileSync('src/content/workshops/beginner-heels-workshop.json', 'utf8'),
) as WorkshopFile;

const TOLERANCE = 0.07;

test('what to expect: every step gets lit while scrolling, with its title near 40% down the screen', async ({
  page,
}) => {
  await page.goto('/');
  await page.waitForFunction(() => window.__motion?.frozen === null);
  const scans = await scanSteps(page);
  for (const [index, scan] of scans.entries()) {
    const name = steps[index]?.title ?? String(index);
    expect(
      scan.lit.length,
      `"${name}" is lit at some scroll point`,
    ).toBeGreaterThan(0);
    for (const at of scan.lit) {
      expect(
        Math.abs(at - 0.4),
        `"${name}" lit with its title at ${at.toFixed(2)} of the window`,
      ).toBeLessThanOrEqual(TOLERANCE);
    }
  }
});

for (const [index, step] of steps.entries()) {
  test(`what to expect, step ${String(index + 1)} "${step.title}", frozen: lit, and its words stay inside the window`, async ({
    page,
  }) => {
    await page.goto('/?freeze=expect:0');
    await page.waitForFunction(() => window.__motion?.frozen === 'expect');
    const progress = await progressOfStep(page, index);
    await page.goto(`/?freeze=expect:${String(progress)}`);
    await page.waitForFunction(() => window.__motion?.frozen === 'expect');
    const item = stepTitled(page, step.title);
    await item.scrollIntoViewIfNeeded();
    await expect(item).toContainText(step.title);
    const weight = await item.evaluate((element) =>
      Number(getComputedStyle(element).getPropertyValue('--w')),
    );
    expect(weight, 'the step for this progress is lit').toBeGreaterThanOrEqual(
      0.99,
    );
    const inside = await item.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const spill = [...element.querySelectorAll('span')].some(
        (span) => span.scrollWidth > span.clientWidth + 1,
      );
      return { left: box.left, right: box.right, spill, width: innerWidth };
    });
    expect(inside.left).toBeGreaterThanOrEqual(0);
    expect(inside.right).toBeLessThanOrEqual(inside.width);
    expect(inside.spill, 'no word scrolls sideways').toBe(false);
  });
}

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('what to expect is a plain list with every paragraph open', async ({
    page,
  }) => {
    await page.goto('/');
    const list = page.getByTestId('expect-steps');
    await expect(list).not.toHaveClass(/is-scrub/);
    for (const step of steps) {
      await expect(list.getByText(step.description)).toBeVisible();
    }
  });
});
