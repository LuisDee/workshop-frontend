import { readFileSync } from 'node:fs';
import {
  builtPages,
  lowContrast,
  pageProblems,
  walkTabs,
  frameTimes,
  worstFrameContrast,
} from './a11y-support';
import { test, expect } from './fixtures';

const clip = readFileSync('tests/fixtures/tiny.mp4');

function fulfillClip(route: import('@playwright/test').Route) {
  const range = /bytes=(\d+)-(\d*)/.exec(route.request().headers().range ?? '');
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
      const response = await page.goto(`${built.visit}?freeze=hero-parallax:0`);
      expect(response?.status()).toBe(built.status);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      expect(await pageProblems(page)).toEqual([]);
    });
  }
});

test('the keyboard reaches the buy link, with a focus mark at every stop and no trap', async ({
  page,
}) => {
  await page.goto('/');
  const stops = await walkTabs(page);
  expect(
    stops.some((stop) => stop.testid?.startsWith('buy-link') === true),
  ).toBe(true);
});

test.describe('text over video', () => {
  async function serve(
    page: import('@playwright/test').Page,
    baseURL: string | undefined,
    style: string,
    clip = '/__fixture/tiny.mp4',
  ) {
    const origin = new URL(baseURL ?? '').origin;
    await page.route(`${origin}/__fixture/**`, (route) => {
      const { pathname } = new URL(route.request().url());
      if (pathname === '/__fixture/tiny.mp4') return fulfillClip(route);
      return route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1"><title>clip</title></head><body style="margin:0">
<video src="${clip}" muted playsinline preload="auto" style="width:320px;height:180px"></video>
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

  test('samples the clip every quarter second, within the cap', async ({
    page,
    baseURL,
  }) => {
    await serve(page, baseURL, '');
    const duration = await page.evaluate(async () => {
      const clip = document.querySelector('video');
      if (!clip) return 0;
      if (clip.readyState < 1) {
        await new Promise((resolve) => {
          clip.addEventListener('loadedmetadata', resolve, { once: true });
        });
      }
      return clip.duration;
    });
    expect(duration).toBeGreaterThan(0);
    const [measured] = await worstFrameContrast(page);
    expect(measured?.frames).toBeGreaterThanOrEqual(duration / 0.25);
    expect(measured?.frames).toBeLessThanOrEqual(240);
    expect(frameTimes(1000)).toHaveLength(240);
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

  test('reports text over a clip that never loads instead of passing it', async ({
    page,
    baseURL,
  }) => {
    await serve(page, baseURL, 'background:#000', '/__fixture/missing.mp4');
    const problems = await pageProblems(page);
    expect(
      problems.filter((problem) => problem.startsWith('text over video')),
    ).toEqual([
      'text over video "Caption over the clip" was not measured, the clip never loaded',
    ]);
  });

  test('reports text over a clip that has no visible box', async ({
    page,
    baseURL,
  }) => {
    await serve(page, baseURL, 'padding:20px;font-size:0');
    const problems = await pageProblems(page);
    expect(
      problems.filter((problem) => problem.startsWith('text over video')),
    ).toEqual([
      'text over video "Caption over the clip" was not measured, it has no visible box',
    ]);
  });

  test('the page check fails without a scrim and passes with one', async ({
    page,
    baseURL,
  }) => {
    const overVideo = async () =>
      (await pageProblems(page)).filter((problem) =>
        problem.startsWith('text over video'),
      );
    await serve(page, baseURL, '');
    expect(await overVideo()).toHaveLength(1);
    await serve(page, baseURL, 'background:#000');
    expect(await overVideo()).toEqual([]);
  });
});

test.describe('the keyboard walk over a fixture page', () => {
  async function serve(
    page: import('@playwright/test').Page,
    baseURL: string | undefined,
    body: string,
  ) {
    const origin = new URL(baseURL ?? '').origin;
    await page.route(`${origin}/__fixture/**`, (route) =>
      new URL(route.request().url()).pathname === '/__fixture/tiny.mp4'
        ? fulfillClip(route)
        : route.fulfill({
            contentType: 'text/html',
            body: `<!doctype html><html lang="en"><head><title>walk</title><style>a:focus-visible,video:focus-visible{outline:3px solid #00f}</style></head><body style="margin:0">${body}</body></html>`,
          }),
    );
    await page.goto(`${origin}/__fixture/`);
  }

  test('a video with controls is one stop, not a trap', async ({
    page,
    baseURL,
    browserName,
  }) => {
    test.skip(
      browserName === 'webkit',
      "WebKit with a controlled video: the links before and after it show no focus mark in the walk's blur/focus screenshot comparison (not a blob: problem; blob: is allowed now)",
    );
    await serve(
      page,
      baseURL,
      '<a href="#first">first</a> <video controls muted src="/__fixture/tiny.mp4" style="width:320px;height:180px"></video> <a href="#last">last</a>',
    );
    const stops = await walkTabs(page);
    expect(stops.map((stop) => stop.name)).toEqual([
      '<a> "first"',
      '<video> ""',
      '<a> "last"',
    ]);
  });

  test('a real loop between links is still a trap', async ({
    page,
    baseURL,
  }) => {
    await serve(
      page,
      baseURL,
      `<a href="#a">a</a> <a href="#b">b</a> <a href="#c" id="c">c</a>
<script>document.getElementById('c').addEventListener('keydown', (event) => {
  if (event.key !== 'Tab') return;
  event.preventDefault();
  document.querySelector('a[href="#b"]').focus();
});</script>`,
    );
    await expect(walkTabs(page)).rejects.toThrow(/focus came back to <a>/);
  });
});

test('the thanks page has no video, so nothing to measure', async ({
  page,
}) => {
  await page.goto('/thanks/');
  expect(await worstFrameContrast(page)).toEqual([]);
});
