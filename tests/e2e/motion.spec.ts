import type { Locator } from '@playwright/test';
import { test, expect } from './fixtures';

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
    }
    return undefined;
  });
}

test.describe('sample scene content without motion', () => {
  test.describe('javascript off', () => {
    test.use({ javaScriptEnabled: false });

    test('content and bar are visible', async ({ page }) => {
      await page.goto('/');
      await expect(
        page.getByRole('heading', { name: 'Scroll scene' }),
      ).toBeVisible();
      await expect(
        page.getByText('The words stay put without it.'),
      ).toBeVisible();
      await expect(page.getByTestId('sample-bar')).toBeVisible();
      for (const content of [
        page.getByRole('heading', { name: 'Scroll scene' }),
        page.getByText('The words stay put without it.'),
        page.getByTestId('sample-bar'),
      ]) {
        expect(await hiddenBy(content)).toBeUndefined();
      }
    });
  });

  test.describe('reduced motion', () => {
    test.use({ reducedMotion: 'reduce' });

    test('content is visible, fully opaque and not moved', async ({ page }) => {
      await page.goto('/');
      const card = page.getByTestId('sample-card');
      await expect(card).toBeVisible();
      await expect(
        page.getByText('The words stay put without it.'),
      ).toBeVisible();
      await expect(card).toHaveCSS('opacity', '1');
      await expect(card).toHaveCSS('transform', 'none');
      await page.evaluate(() => {
        window.scrollBy(0, 600);
      });
      await expect(card).toHaveCSS('transform', 'none');
    });
  });
});

test('a frozen scene is held at the requested progress', async ({ page }) => {
  await page.goto('/?freeze=sample:0.5');
  await page.waitForFunction(() => window.__motion !== undefined);
  const bar = page.getByTestId('sample-bar');
  await expect(bar).toHaveCSS('transform', /^matrix\(0\.5, 0, 0, 1,/);
  await page.evaluate(() => {
    window.scrollBy(0, 400);
  });
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(400);
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(resolve);
        });
      }),
  );
  await expect(bar).toHaveCSS('transform', /^matrix\(0\.5, 0, 0, 1,/);
});

test('freezing an unknown scene reports a clear error', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/?freeze=nope:0.5');
  await expect.poll(() => errors.join('\n')).toContain('unknown scene "nope"');
});
