import { readFileSync } from 'node:fs';
import type { Locator, Page } from '@playwright/test';
import { test, expect } from './fixtures';

interface WorkshopFile {
  whatToExpect: string[];
}
const { whatToExpect: steps } = JSON.parse(
  readFileSync('src/content/workshops/beginner-heels-workshop.json', 'utf8'),
) as WorkshopFile;

/** Each step holds for 3 of the scene's 17.8 seconds. This is the middle of step `index`. */
function middleOf(index: number) {
  return Math.round(((index * 3 + 1.5) / 17.8) * 1000) / 1000;
}

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (box === null) throw new Error('scene not drawn');
  return box;
}

/** The box that the words of the shown step really take, as numbers. */
function textBoxOf(page: Page, step: string) {
  return page
    .getByTestId('steps')
    .getByRole('listitem')
    .filter({ hasText: step })
    .evaluate((item) => {
      const title = item.querySelector('[data-title]');
      if (title === null) throw new Error('step has no title');
      const range = document.createRange();
      range.selectNodeContents(title);
      const box = range.getBoundingClientRect();
      return {
        left: box.left,
        right: box.right,
        top: box.top,
        bottom: box.bottom,
        spill: title.scrollWidth - title.clientWidth,
      };
    });
}

for (const [index, step] of steps.entries()) {
  test(`what to expect, card ${String(index + 1).padStart(2, '0')} "${step}", keeps its words inside the card and clear of the dots rail`, async ({
    page,
  }) => {
    await page.goto(`/?freeze=expect:${String(middleOf(index))}`);
    await page.waitForFunction(() => window.__motion?.frozen === 'expect');
    const item = page
      .getByTestId('steps')
      .getByRole('listitem')
      .filter({ hasText: step });
    await expect(item).toBeVisible();
    const plate = await boxOf(page.getByTestId('expect-plate'));
    const rail = await boxOf(page.getByTestId('expect-rail'));
    const text = await textBoxOf(page, step);
    expect(text.left, 'words start inside the card').toBeGreaterThanOrEqual(
      plate.x,
    );
    expect(text.right, 'words end inside the card').toBeLessThanOrEqual(
      plate.x + plate.width,
    );
    expect(
      text.spill,
      'the heading does not scroll sideways',
    ).toBeLessThanOrEqual(0);
    expect(text.right, 'words end before the dots rail').toBeLessThanOrEqual(
      rail.x,
    );
  });
}

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('what to expect is a plain list whose words all stay inside the card', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.getByTestId('expect-track')).not.toHaveClass(/is-pinned/);
    await expect(page.getByTestId('expect-rail')).toBeHidden();
    const plate = await boxOf(page.getByTestId('expect-plate'));
    for (const step of steps) {
      const text = await textBoxOf(page, step);
      expect(text.right, `"${step}" ends inside the card`).toBeLessThanOrEqual(
        plate.x + plate.width,
      );
      expect(
        text.spill,
        `"${step}" does not scroll sideways`,
      ).toBeLessThanOrEqual(0);
    }
  });
});
