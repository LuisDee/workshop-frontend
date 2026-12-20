import { readFileSync } from 'node:fs';
import type { Locator, Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { stepTitled } from './expect-helpers';

interface WorkshopFile {
  whatToExpect: { title: string; description: string }[];
}
const { whatToExpect: steps } = JSON.parse(
  readFileSync('src/content/workshops/beginner-heels-workshop.json', 'utf8'),
) as WorkshopFile;

function hiddenBy(locator: Locator) {
  return locator.evaluate((element) => {
    for (let node: Element | null = element; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (Number(style.opacity) < 1) {
        return `opacity ${style.opacity} on <${node.tagName.toLowerCase()}>`;
      }
      if (style.clipPath !== 'none') {
        return `clip-path ${style.clipPath} on <${node.tagName.toLowerCase()}>`;
      }
      if (style.visibility === 'hidden') {
        return `visibility hidden on <${node.tagName.toLowerCase()}>`;
      }
    }
    return undefined;
  });
}

function stepsOf(page: Page) {
  return page.getByTestId('expect-step');
}

async function settle(page: Page) {
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(resolve);
        });
      }),
  );
}

function weights(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll('[data-step]')].map((step) =>
      Number(getComputedStyle(step).getPropertyValue('--w')),
    ),
  );
}

test.describe('the page content without motion', () => {
  test.describe('javascript off', () => {
    test.use({ javaScriptEnabled: false });

    test('the sections and every step of what to expect are visible, paragraph and all', async ({
      page,
    }) => {
      await page.goto('/');
      await expect(
        page.getByRole('heading', { name: 'What to expect' }),
      ).toBeVisible();
      await expect(stepsOf(page)).toHaveCount(steps.length);
      for (const step of steps) {
        const item = stepTitled(page, step.title);
        await expect(item.getByText(step.description)).toBeVisible();
        expect(await hiddenBy(item)).toBeUndefined();
      }
      await page.evaluate(() =>
        Promise.all(
          document.getAnimations().map((animation) => animation.finished),
        ),
      );
      for (const content of [
        page.getByRole('heading', { name: 'What to expect' }),
        page.getByRole('region', { name: 'Contact us' }),
        page.getByRole('heading', { name: 'Tickets' }),
        page.getByTestId('buy-link'),
      ]) {
        await expect(content).toBeVisible();
        expect(await hiddenBy(content)).toBeUndefined();
      }
    });
  });

  test.describe('reduced motion', () => {
    test.use({ reducedMotion: 'reduce' });

    test('the steps stay a plain list, nothing moves and no video plays', async ({
      page,
    }) => {
      await page.goto('/');
      await expect(stepsOf(page)).toHaveCount(steps.length);
      for (const step of await stepsOf(page).all()) {
        await expect(step).toBeVisible();
        expect(await hiddenBy(step)).toBeUndefined();
      }
      await expect(page.getByTestId('expect-steps')).not.toHaveClass(
        /is-scrub/,
      );
      await page.evaluate(() => {
        window.scrollBy(0, 600);
      });
      await settle(page);
      const moved = await page.evaluate(() =>
        [...document.querySelectorAll('[data-reel], [data-card]')].map(
          (element) => (element as HTMLElement).style.translate,
        ),
      );
      expect(moved.every((value) => value === '')).toBe(true);
      await expect(page.getByTestId('hero-reel')).toHaveCSS(
        'transform',
        'none',
      );
      const playing = await page.evaluate(
        () =>
          [...document.querySelectorAll('video')].filter((v) => !v.paused)
            .length,
      );
      expect(playing).toBe(0);
      await expect(page.getByTestId('buy-link')).toBeVisible();
    });
  });
});

test('a frozen what-to-expect scene lights one step and stays put when scrolled', async ({
  page,
}) => {
  await page.goto('/?freeze=expect:0.5');
  await page.waitForFunction(() => window.__motion?.frozen === 'expect');
  await expect(page.getByTestId('expect-steps')).toHaveClass(/is-scrub/);
  const held = await weights(page);
  expect(held.reduce((sum, weight) => sum + weight, 0)).toBeCloseTo(1, 1);
  await page.evaluate(() => {
    window.scrollBy(0, 400);
  });
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(400);
  await settle(page);
  expect(await weights(page)).toEqual(held);
});

test('a frozen what-to-expect scene starts on the first step and ends on the last', async ({
  page,
}) => {
  for (const [progress, lit] of [
    [0, 0],
    [1, steps.length - 1],
  ] as const) {
    await page.goto(`/?freeze=expect:${String(progress)}`);
    await page.waitForFunction(() => window.__motion?.frozen === 'expect');
    const found = await weights(page);
    expect(found[lit]).toBeGreaterThanOrEqual(0.99);
    expect(found.filter((weight) => weight > 0.01)).toHaveLength(1);
  }
});

test('a frozen hero scene holds the footage frame 22% of its height down', async ({
  page,
}) => {
  await page.goto('/?freeze=hero-parallax:1');
  await page.waitForFunction(() => window.__motion?.frozen === 'hero-parallax');
  const { shift, height } = await page.evaluate(() => {
    const reel = document.querySelector<HTMLElement>('[data-reel]');
    if (reel === null) throw new Error('no reel');
    return {
      shift: new DOMMatrix(getComputedStyle(reel).transform).m42,
      height: reel.offsetHeight,
    };
  });
  expect(shift / height).toBeCloseTo(0.22, 2);
  const card = await page.evaluate(
    () => document.querySelector<HTMLElement>('[data-card]')?.style.translate,
  );
  expect(card).toMatch(/^0(px)? -\d/);
});

test('a frozen tickets scene holds the footage scaled inside its frame', async ({
  page,
}) => {
  await page.goto('/?freeze=tickets-parallax:0');
  await page.waitForFunction(
    () => window.__motion?.frozen === 'tickets-parallax',
  );
  const video = page.getByTestId('tickets-video');
  await expect(video).toHaveCSS('transform', /^matrix\(1\.17, 0, 0, 1\.17,/);
});

test('freezing an unknown scene reports a clear error', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/?freeze=nope:0.5');
  await expect.poll(() => errors.join('\n')).toContain('unknown scene "nope"');
});
