import { readFileSync } from 'node:fs';
import {
  builtPages,
  scan,
  walkTabs,
  worstFrameContrast,
  type TextOverVideo,
} from './a11y-support';
import { test, expect } from './fixtures';

const lowContrast = (measured: TextOverVideo[]) =>
  measured.filter((item) => item.ratio < item.needed);

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  for (const built of builtPages()) {
    test(`${built.visit} honours reduced motion (${built.file})`, async ({
      page,
    }) => {
      await page.goto(built.visit);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      const moving = await page.evaluate(() => {
        const playing = [...document.querySelectorAll('video')]
          .filter((video) => !video.paused)
          .map(() => 'a video is playing');
        const running = document
          .getAnimations()
          .filter((animation) => animation.playState === 'running')
          .filter((animation) => {
            const timing = animation.effect?.getComputedTiming();
            const target =
              animation.effect instanceof KeyframeEffect
                ? animation.effect.target
                : null;
            const box = target?.getBoundingClientRect();
            return (
              timing !== undefined &&
              (timing.duration as number) > 10 &&
              box !== undefined &&
              box.width > 0 &&
              box.height > 0
            );
          })
          .map((animation) => `animation ${animation.id}`);
        return [...playing, ...running];
      });
      expect(moving).toEqual([]);
    });
  }
});

test.describe('every built page', () => {
  for (const built of builtPages()) {
    test(`${built.visit} has no accessibility violations (${built.file})`, async ({
      page,
    }) => {
      await page.goto(built.visit);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      expect(await scan(page)).toEqual([]);
    });
  }
});

test('the keyboard reaches the buy link, with a focus mark at every stop and no trap', async ({
  page,
}) => {
  await page.goto('/');
  const stops = await walkTabs(page);
  expect(stops.map((stop) => stop.testid)).toContain('buy-link');
});

test.describe('text over video', () => {
  const clip = readFileSync('tests/fixtures/tiny.mp4');

  async function serve(
    page: import('@playwright/test').Page,
    baseURL: string | undefined,
    style: string,
  ) {
    const origin = new URL(baseURL ?? '').origin;
    await page.route(`${origin}/__fixture/**`, (route) => {
      const { pathname } = new URL(route.request().url());
      if (pathname === '/__fixture/tiny.mp4') {
        const range = /bytes=(\d+)-(\d*)/.exec(
          route.request().headers().range ?? '',
        );
        const start = Number(range?.[1] ?? 0);
        const end = range?.[2] ? Number(range[2]) : clip.length - 1;
        return route.fulfill({
          status: range ? 206 : 200,
          contentType: 'video/mp4',
          headers: {
            'accept-ranges': 'bytes',
            'content-range': `bytes ${String(start)}-${String(end)}/${String(clip.length)}`,
          },
          body: clip.subarray(start, end + 1),
        });
      }
      return route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><html lang="en"><head><title>clip</title></head><body style="margin:0">
<video src="/__fixture/tiny.mp4" muted playsinline preload="auto" style="width:320px;height:180px"></video>
<p data-testid="caption" style="position:absolute;top:60px;left:20px;margin:0;font:700 24px sans-serif;color:#fff;${style}">Caption over the clip</p>
</body></html>`,
      });
    });
    await page.goto(`${origin}/__fixture/`);
  }

  test('finds the video and measures text over it on every frame', async ({
    page,
    baseURL,
  }) => {
    await serve(page, baseURL, '');
    const measured = await worstFrameContrast(page);
    expect(measured.map((item) => item.text)).toEqual([
      'Caption over the clip',
    ]);
    expect(measured[0]?.time).toBeGreaterThanOrEqual(0);
  });

  test('passes light text on a dark scrim over the clip', async ({
    page,
    baseURL,
  }) => {
    await serve(page, baseURL, 'background:#000');
    expect(lowContrast(await worstFrameContrast(page))).toEqual([]);
  });

  test('fails light text straight over the clip', async ({ page, baseURL }) => {
    await serve(page, baseURL, '');
    const [worst] = lowContrast(await worstFrameContrast(page));
    expect(worst?.text).toBe('Caption over the clip');
  });
});

test('the thanks page has no video, so nothing to measure', async ({
  page,
}) => {
  await page.goto('/thanks/');
  expect(await worstFrameContrast(page)).toEqual([]);
});
