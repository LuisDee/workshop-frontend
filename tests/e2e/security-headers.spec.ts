import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';

const require = createRequire(import.meta.url);
const read = (path: string) => readFileSync(path);

const EXPECTED_HEADERS = {
  'content-security-policy': "frame-ancestors 'none'",
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy':
    'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
};

// Playwright's WebKit on Linux may lack a decoder for the clip. The policy decides
// whether the file loads, so the test asserts the request and no violation.
const MEDIA_ERR_SRC_NOT_SUPPORTED = 4;

const metaPolicy = (html: string) =>
  /<meta http-equiv="content-security-policy" content="([^"]*)"/i.exec(
    html,
  )?.[1] ?? '';

async function watchViolations(page: Page) {
  await page.addInitScript(() => {
    const seen: string[] = [];
    (window as unknown as { violations: string[] }).violations = seen;
    document.addEventListener('securitypolicyviolation', (event) => {
      seen.push(`${event.violatedDirective} ${event.blockedURI}`);
    });
  });
  const consoleProblems: string[] = [];
  // Playwright's WebKit build logs this for every <video> it draws, with or
  // without a Content-Security-Policy that allows blob: images. It is the
  // engine's own control icons, not the page. CSP violations are still caught
  // by the securitypolicyviolation listener above.
  const webkitControlIcon = /^Button failed to load, iconName = [\w-]+-placard/;
  page.on('console', (message) => {
    if (
      ['error', 'warning'].includes(message.type()) &&
      !webkitControlIcon.test(message.text())
    ) {
      consoleProblems.push(message.text());
    }
  });
  return {
    consoleProblems,
    violations: () =>
      page.evaluate(
        () => (window as unknown as { violations: string[] }).violations,
      ),
  };
}

test.describe('headers', () => {
  for (const path of ['/', '/robots.txt', '/_astro/anything.js']) {
    test(`every standard header is present with its exact value on ${path}`, async ({
      request,
    }) => {
      const response = await request.get(path);
      const headers = response.headers();
      for (const [name, value] of Object.entries(EXPECTED_HEADERS)) {
        expect(headers[name], name).toBe(value);
      }
    });
  }

  test('the page carries exactly the intended policy, hashes aside', async ({
    request,
  }) => {
    const html = await (await request.get('/')).text();
    const directives = metaPolicy(html)
      .replace(/\s*'sha(256|384|512)-[^']*'/g, '')
      .split(';')
      .map((directive) => directive.trim())
      .filter((directive) => directive !== '')
      .sort();
    expect(directives).toEqual(
      [
        "base-uri 'self'",
        "default-src 'self'",
        "form-action 'self'",
        "img-src 'self' data:",
        "media-src 'self'",
        "object-src 'none'",
        "script-src 'self'",
        "style-src 'self'",
      ].sort(),
    );
  });
});

test.describe('the policy in the browser', () => {
  test('the page loads with zero violations and nothing in the console', async ({
    page,
  }) => {
    const watch = await watchViolations(page);
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    expect(await watch.violations()).toEqual([]);
    expect(watch.consoleProblems).toEqual([]);
  });

  test('inline script and foreign script are refused, a same-origin script runs', async ({
    page,
  }) => {
    await page.route('**/_astro/allowed.js', (route) =>
      route.fulfill({
        contentType: 'text/javascript',
        body: 'window.sameOriginRan = true;',
      }),
    );
    const watch = await watchViolations(page);
    await page.goto('/');

    await page.evaluate(() => {
      const inline = document.createElement('script');
      inline.textContent = 'window.inlineRan = true;';
      document.head.append(inline);
      const foreign = document.createElement('script');
      foreign.src = 'https://example.com/foreign.js';
      document.head.append(foreign);
      const own = document.createElement('script');
      own.src = '/_astro/allowed.js';
      document.head.append(own);
    });

    await expect
      .poll(() => page.evaluate(() => 'sameOriginRan' in window))
      .toBe(true);
    const flags = await page.evaluate(() => ({
      inline: 'inlineRan' in window,
      foreign: 'foreignRan' in window,
    }));
    expect(flags).toEqual({ inline: false, foreign: false });

    const violations = await watch.violations();
    expect(violations).toHaveLength(2);
    expect(violations.some((v) => v.endsWith('inline'))).toBe(true);
    expect(violations.some((v) => v.includes('example.com'))).toBe(true);
  });

  test('another origin cannot frame the page, and the page still opens on its own', async ({
    page,
    context,
    baseURL,
  }) => {
    const ours = new URL(baseURL ?? '');
    const parent = new URL(ours);
    parent.hostname = '127.0.0.1';
    await page.route(`${parent.origin}/parent`, (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><iframe src="${ours.origin}/" onload="document.title = 'framed'"></iframe>`,
      }),
    );
    // Chromium otherwise refuses loopback to loopback frames before the policy is read. WebKit has no such permission and rejects the call.
    await context
      .grantPermissions(['local-network-access'], { origin: parent.origin })
      .catch(() => undefined);
    await page.goto(`${parent.origin}/parent`);
    await expect(page).toHaveTitle('framed');
    await expect(page.frameLocator('iframe').getByRole('heading')).toHaveCount(
      0,
    );

    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  });
});

test('GSAP, Lenis and a video keep working under the shipped policy', async ({
  page,
  request,
  baseURL,
  browserName,
}) => {
  const origin = new URL(baseURL ?? '').origin;
  const real = await request.get('/');
  const policy = metaPolicy(await real.text());
  const csp = real.headers()['content-security-policy'] ?? '';

  const page_html = `<!doctype html><html><head>
<meta http-equiv="content-security-policy" content="${policy}">
<script src="/__fixture/gsap.min.js"></script>
<script type="module" src="/__fixture/app.js"></script>
</head><body><div id="box">box</div>
<div id="spacer"></div>
<video id="clip" src="/__fixture/tiny.mp4" muted playsinline preload="auto"></video>
</body></html>`;
  const app = `
import Lenis from '/__fixture/lenis.mjs';
window.fixtureDone = (async () => {
  const box = document.getElementById('box');
  document.getElementById('spacer').style.height = '4000px';
  await gsap.to(box, { opacity: 0.25, x: 40, duration: 0.05 });
  const lenis = new Lenis();
  lenis.scrollTo(500, { immediate: true });
  const clip = document.getElementById('clip');
  if (clip.readyState < 2 && !clip.error) {
    await new Promise((resolve) => {
      clip.addEventListener('loadeddata', resolve, { once: true });
      clip.addEventListener('error', resolve, { once: true });
      setTimeout(resolve, 5000);
    });
  }
  return {
    opacity: getComputedStyle(box).opacity,
    transform: getComputedStyle(box).transform,
    scrollY: Math.round(window.scrollY),
    readyState: clip.readyState,
    networkState: clip.networkState,
    mediaError: clip.error ? clip.error.code : null,
  };
})();`;

  const mp4 = read('tests/fixtures/tiny.mp4');
  let mp4Requests = 0;
  const files: Record<string, { body: Buffer | string; type: string }> = {
    '/__fixture/': { body: page_html, type: 'text/html' },
    '/__fixture/app.js': { body: app, type: 'text/javascript' },
    '/__fixture/gsap.min.js': {
      body: read(require.resolve('gsap/dist/gsap.min.js')),
      type: 'text/javascript',
    },
    '/__fixture/lenis.mjs': {
      body: read(require.resolve('lenis/dist/lenis.mjs')),
      type: 'text/javascript',
    },
  };
  await page.route(`${origin}/__fixture/**`, (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    if (pathname === '/__fixture/tiny.mp4') {
      mp4Requests += 1;
      const range = /bytes=(\d+)-(\d*)/.exec(request.headers().range ?? '');
      const start = Number(range?.[1] ?? 0);
      const end = range?.[2] ? Number(range[2]) : mp4.length - 1;
      return route.fulfill({
        status: range ? 206 : 200,
        contentType: 'video/mp4',
        headers: {
          'accept-ranges': 'bytes',
          'content-range': `bytes ${String(start)}-${String(end)}/${String(mp4.length)}`,
        },
        body: mp4.subarray(start, end + 1),
      });
    }
    const file = files[pathname];
    if (!file) return route.abort();
    return route.fulfill({
      contentType: file.type,
      headers: { 'content-security-policy': csp },
      body: file.body,
    });
  });

  const watch = await watchViolations(page);
  await page.goto(`${origin}/__fixture/`, { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(
    () =>
      (
        window as unknown as {
          fixtureDone: Promise<{
            opacity: string;
            transform: string;
            scrollY: number;
            readyState: number;
            networkState: number;
            mediaError: number | null;
          }>;
        }
      ).fixtureDone,
  );

  expect(Number(result.opacity)).toBeCloseTo(0.25);
  expect(result.transform).not.toBe('none');
  expect(result.scrollY).toBeGreaterThan(400);
  expect(mp4Requests).toBeGreaterThan(0);
  expect([null, MEDIA_ERR_SRC_NOT_SUPPORTED]).toContain(result.mediaError);
  expect(await watch.violations()).toEqual([]);
  expect(watch.consoleProblems, browserName).toEqual([]);
});
