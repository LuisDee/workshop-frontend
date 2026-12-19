import type { Page, Request } from '@playwright/test';
import { test, expect } from './fixtures';
import { RUNS_ON, workshop } from './checkout-helpers';

test.beforeEach(({}, info) => {
  test.skip(
    !RUNS_ON.includes(info.project.name),
    'the error journeys run on the two desktops and one WebKit phone only',
  );
});

const { slug } = workshop;
const checkout = new RegExp(`/offline/checkout/${slug}(\\?tier=[a-z]+)?$`);
const availabilityPath = `**/offline/availability/${slug}`;
const endpoint = '**/api/client-error';

interface Report {
  kind: string;
  message: string;
  path: string;
}

async function watch(page: Page) {
  await page.addInitScript(() => {
    const bodies: string[] = [];
    Object.defineProperty(window, '__beaconBodies', { value: bodies });
    const original = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = (url, data) => {
      if (data instanceof Blob) {
        void data.text().then((text) => bodies.push(text));
      }
      return original(url, data);
    };
  });
  const requests: Request[] = [];
  const answers: number[] = [];
  page.on('request', (request) => {
    if (request.url().endsWith('/api/client-error')) requests.push(request);
  });
  page.on('response', (response) => {
    if (response.url().endsWith('/api/client-error')) {
      answers.push(response.status());
      if (response.status() !== 204) {
        const req = response.request();
        console.log(
          '[2.26]',
          JSON.stringify({
            status: response.status(),
            method: req.method(),
            headers: req.headers(),
            post: req.postData(),
            size: req.postDataBuffer()?.length,
            resHeaders: response.headers(),
          }),
        );
      }
    }
  });
  const reports = () =>
    page.evaluate(() =>
      (window as unknown as { __beaconBodies: string[] }).__beaconBodies.map(
        (body) => JSON.parse(body) as Report,
      ),
    );
  return { requests, answers, reports };
}

const quiet = (page: Page) =>
  page.evaluate(async () => {
    await fetch(location.href, { cache: 'no-store' });
  });

type Seen = Awaited<ReturnType<typeof watch>>;

async function reported(seen: Seen, count: number): Promise<Report[]> {
  await expect.poll(() => seen.requests.length).toBe(count);
  await expect.poll(async () => (await seen.reports()).length).toBe(count);
  return seen.reports();
}

const throwLater = (page: Page, message: string) =>
  page.evaluate((text) => {
    queueMicrotask(() => {
      throw new Error(text);
    });
  }, message);

test.describe('the page reports what breaks, and the buy link never depends on it', () => {
  test('a healthy page load reports nothing', async ({ page }) => {
    const seen = await watch(page);
    await page.goto('/');
    await expect(page.getByTestId('availability')).toBeVisible();
    await quiet(page);
    expect(seen.requests).toHaveLength(0);
  });

  test('a script error posts one allowlisted report with no query string', async ({
    page,
  }) => {
    const seen = await watch(page);
    await page.goto('/?utm=private#frag');
    await throwLater(page, 'seeded failure ?token=abc123');
    const [report] = await reported(seen, 1);
    await quiet(page);
    expect(seen.requests).toHaveLength(1);
    expect(Object.keys(report ?? {}).sort()).toEqual([
      'kind',
      'message',
      'path',
    ]);
    expect(report?.kind).toBe('script');
    expect(report?.path).toBe('/');
    expect(report?.message).toContain('seeded failure');
    expect(JSON.stringify(report)).not.toMatch(/token|abc123|utm|private|\?/);
    await expect.poll(() => seen.answers).toEqual([204]);
  });

  test('an unhandled rejection is reported as a script error', async ({
    page,
  }) => {
    const seen = await watch(page);
    await page.goto('/');
    await page.evaluate(() => {
      void Promise.reject(new Error('rejected on purpose'));
    });
    const [report] = await reported(seen, 1);
    expect(report?.kind).toBe('script');
    expect(report?.message).toContain('rejected on purpose');
  });

  test('a page that keeps failing sends three reports at most', async ({
    page,
  }) => {
    const seen = await watch(page);
    await page.goto('/');
    await page.evaluate(() => {
      for (let n = 0; n < 8; n += 1) {
        queueMicrotask(() => {
          throw new Error(`again ${String(n)}`);
        });
      }
    });
    await reported(seen, 3);
    await quiet(page);
    expect(seen.requests).toHaveLength(3);
  });

  test('without sendBeacon the report still arrives, by a keepalive fetch', async ({
    page,
  }) => {
    const seen = await watch(page);
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'sendBeacon', { value: undefined });
    });
    await page.goto('/');
    await throwLater(page, 'no beacon here');
    await expect.poll(() => seen.requests.length).toBe(1);
    const [request] = seen.requests;
    expect(request?.method()).toBe('POST');
    const body = JSON.parse(request?.postData() ?? 'null') as Report;
    expect(body.kind).toBe('script');
    expect(body.message).toContain('no beacon here');
    await expect.poll(() => seen.answers).toEqual([204]);
  });

  test('availability answering 500 is reported as an availability failure', async ({
    page,
  }) => {
    const seen = await watch(page);
    await page.route(availabilityPath, (route) =>
      route.fulfill({ status: 500, body: 'boom' }),
    );
    await page.goto('/');
    expect(await reported(seen, 1)).toEqual([
      {
        kind: 'availability',
        message: 'availability answered 500',
        path: '/',
      },
    ]);
    await expect(page.getByTestId('availability')).toHaveAttribute(
      'data-state',
      'limited',
    );
  });

  test('availability that cannot be reached is reported once', async ({
    page,
  }) => {
    const seen = await watch(page);
    await page.route(availabilityPath, (route) => route.abort('failed'));
    await page.goto('/');
    const [report] = await reported(seen, 1);
    expect(report?.kind).toBe('availability');
  });

  test('a video that fails to load is reported as a video failure', async ({
    page,
  }) => {
    const seen = await watch(page);
    await page.goto('/');
    await page.evaluate(() => {
      const video = document.createElement('video');
      const source = document.createElement('source');
      source.src = '/media/missing-clip.mp4?private=1';
      source.type = 'video/mp4';
      video.append(source);
      document.body.append(video);
    });
    await expect.poll(() => seen.requests.length).toBeGreaterThan(0);
    await expect
      .poll(async () => (await seen.reports()).length)
      .toBeGreaterThan(0);
    const [report] = await seen.reports();
    expect(report?.kind).toBe('video');
    expect(report?.message).toContain('/media/missing-clip.mp4');
    expect(report?.message).not.toContain('private');
  });

  test('with the reporting address blocked and two failures, the buy link still reaches checkout', async ({
    page,
  }) => {
    let attempts = 0;
    await page.route(endpoint, (route) => {
      attempts += 1;
      return route.abort('failed');
    });
    await page.route(availabilityPath, (route) =>
      route.fulfill({ status: 500, body: 'boom' }),
    );
    await page.goto('/');
    await throwLater(page, 'seeded failure');
    await expect.poll(() => attempts).toBeGreaterThan(1);
    await page.getByTestId('buy-link').click();
    await expect(page).toHaveURL(checkout);
  });

  test('with scripts blocked the buy link is in the server HTML and still works', async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({
      javaScriptEnabled: false,
      ...(baseURL === undefined ? {} : { baseURL }),
    });
    const page = await context.newPage();
    await page.goto('/');
    await page.getByTestId('buy-link').click();
    await expect(page).toHaveURL(checkout);
    await context.close();
  });
});
