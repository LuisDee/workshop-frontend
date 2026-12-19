import { readFileSync } from 'node:fs';
import type { Locator, Page } from '@playwright/test';
import { expectDuration, STEP_SECONDS } from '../../src/lib/expect-timing';
import { test, expect } from './fixtures';

interface WorkshopFile {
  whatToExpect: string[];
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
  return page.getByTestId('steps').getByRole('listitem');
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

async function shownSteps(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll('[data-step]')]
      .filter((step) => getComputedStyle(step).visibility === 'visible')
      .map((step) => step.querySelector('[data-title]')?.textContent ?? ''),
  );
}

test.describe('the page content without motion', () => {
  test.describe('javascript off', () => {
    test.use({ javaScriptEnabled: false });

    test('the sections and every step of what to expect are visible', async ({
      page,
    }) => {
      await page.goto('/');
      await expect(
        page.getByRole('heading', { name: 'What to expect' }),
      ).toBeVisible();
      await expect(
        page.getByRole('heading', { name: 'The workshop' }),
      ).toBeVisible();
      await expect(stepsOf(page)).toHaveText(
        steps.map((step) => new RegExp(step)),
      );
      for (const content of [
        page.getByRole('heading', { name: 'The workshop' }),
        page.getByRole('region', { name: 'Contact us' }),
        ...(await stepsOf(page).all()),
      ]) {
        await expect(content).toBeVisible();
        expect(await hiddenBy(content)).toBeUndefined();
      }
    });
  });

  test.describe('reduced motion', () => {
    test.use({ reducedMotion: 'reduce' });

    test('the steps stay a plain list and no video plays', async ({ page }) => {
      await page.goto('/');
      await expect(stepsOf(page)).toHaveCount(steps.length);
      for (const step of await stepsOf(page).all()) {
        await expect(step).toBeVisible();
        await expect(step).toHaveCSS('position', 'static');
        expect(await hiddenBy(step)).toBeUndefined();
      }
      await expect(page.getByTestId('expect-track')).not.toHaveClass(
        /is-pinned/,
      );
      await page.evaluate(() => {
        window.scrollBy(0, 600);
      });
      await settle(page);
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

test('a frozen what-to-expect scene shows one step and stays put when scrolled', async ({
  page,
  viewport,
}) => {
  test.skip((viewport?.width ?? 0) >= 1024, 'laptop windows show the rail');
  await page.goto('/?freeze=expect:0.5');
  await page.waitForFunction(() => window.__motion !== undefined);
  await expect(page.getByTestId('expect-track')).toHaveClass(/is-pinned/);
  const held = await shownSteps(page);
  expect(held).toHaveLength(1);
  expect(steps).toContain(held[0]?.trim());
  await page.evaluate(() => {
    window.scrollBy(0, 400);
  });
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(400);
  await settle(page);
  expect(await shownSteps(page)).toEqual(held);
});

test('a frozen what-to-expect scene starts on the first step and ends on the last', async ({
  page,
  viewport,
}) => {
  test.skip((viewport?.width ?? 0) >= 1024, 'laptop windows show the rail');
  await page.goto('/?freeze=expect:0');
  await page.waitForFunction(() => window.__motion?.frozen === 'expect');
  expect((await shownSteps(page)).map((step) => step.trim())).toEqual([
    steps[0],
  ]);
  await page.goto('/?freeze=expect:1');
  await page.waitForFunction(() => window.__motion?.frozen === 'expect');
  expect((await shownSteps(page)).map((step) => step.trim())).toEqual([
    steps.at(-1),
  ]);
});

function litSteps(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll('[data-step]')]
      .filter((step) => Number(getComputedStyle(step).opacity) >= 0.99)
      .map((step) => step.querySelector('[data-title]')?.textContent ?? ''),
  );
}

test.describe('what to expect as a rail on a laptop window', () => {
  test.beforeEach(({ viewport }) => {
    test.skip((viewport?.width ?? 0) < 1024, 'the rail is for laptop windows');
  });

  test('a frozen scene shows every step and lights only the one for that point, and stays put when scrolled', async ({
    page,
  }) => {
    await page.goto('/?freeze=expect:0.5');
    await page.waitForFunction(() => window.__motion !== undefined);
    await expect(page.getByTestId('expect-track')).toHaveClass(/is-rail/);
    expect((await shownSteps(page)).map((step) => step.trim())).toEqual(steps);
    const lit = await litSteps(page);
    expect(lit).toHaveLength(1);
    const due = Math.min(
      steps.length - 1,
      Math.floor((0.5 * expectDuration(steps.length)) / STEP_SECONDS),
    );
    expect(lit[0]?.trim(), 'the row the timeline lights at 0.5').toBe(
      steps[due],
    );
    await page.evaluate(() => {
      window.scrollBy(0, 400);
    });
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(400);
    await settle(page);
    expect(await litSteps(page)).toEqual(lit);
  });

  test('at every point of the run a heading is on screen in the plate', async ({
    page,
  }) => {
    for (let tenth = 0; tenth <= 20; tenth += 1) {
      await page.goto(`/?freeze=expect:${String(tenth / 20)}`);
      await page.waitForFunction(() => window.__motion?.frozen === 'expect');
      const seen = await page.evaluate(() => {
        const plate = document
          .querySelector('[data-testid="expect-plate"]')
          ?.getBoundingClientRect();
        if (!plate) return 0;
        return [...document.querySelectorAll('[data-step]')].filter((step) => {
          const box = step.getBoundingClientRect();
          return (
            getComputedStyle(step).visibility === 'visible' &&
            Number(getComputedStyle(step).opacity) > 0.3 &&
            box.top >= plate.top &&
            box.bottom <= plate.bottom
          );
        }).length;
      });
      expect(seen, `headings on screen at ${String(tenth / 20)}`).toBe(
        steps.length,
      );
    }
  });

  test('a frozen scene starts lit on the first step and ends lit on the last', async ({
    page,
  }) => {
    for (const [progress, step] of [
      [0, steps[0]],
      [1, steps.at(-1)],
    ] as const) {
      await page.goto(`/?freeze=expect:${String(progress)}`);
      await page.waitForFunction(() => window.__motion?.frozen === 'expect');
      expect((await shownSteps(page)).map((item) => item.trim())).toEqual(
        steps,
      );
      expect((await litSteps(page)).map((item) => item.trim())).toEqual([step]);
    }
  });
});

test('a frozen buy pill is hidden at the middle and shown at the ends', async ({
  page,
}) => {
  const pill = page.getByTestId('buy-link');
  await page.goto('/?freeze=buy-pill:0.5');
  await page.waitForFunction(() => window.__motion?.frozen === 'buy-pill');
  await expect(pill).toBeHidden();
  await page.goto('/?freeze=buy-pill:0');
  await page.waitForFunction(() => window.__motion?.frozen === 'buy-pill');
  await expect(pill).toBeVisible();
});

test('a frozen hero scene holds the video scaled', async ({ page }) => {
  await page.goto('/?freeze=hero-parallax:1');
  await page.waitForFunction(() => window.__motion?.frozen === 'hero-parallax');
  await expect(page.getByTestId('hero-video')).toHaveCSS(
    'transform',
    /^matrix\(1\.12, 0, 0, 1\.12,/,
  );
});

test('freezing an unknown scene reports a clear error', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/?freeze=nope:0.5');
  await expect.poll(() => errors.join('\n')).toContain('unknown scene "nope"');
});
