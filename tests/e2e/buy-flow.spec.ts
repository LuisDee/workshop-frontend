import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { EARLY_ENDED_MESSAGE } from '../../src/stripe/desired';
import {
  RUNS_ON,
  checkoutPathOf,
  choosePath,
  control,
  leaveOneEarlyPlace,
  redirectPrefix,
  runJob,
  sell,
  site,
  workshop,
} from './checkout-helpers';

test.beforeEach(({}, info) => {
  test.skip(
    !RUNS_ON.includes(info.project.name),
    'the buy journeys run on the two desktops and one WebKit phone only',
  );
});

const { slug, capacity, title } = workshop;
const deadline = workshop.earlyBird?.deadline.epoch ?? 0;
const checkoutPath = checkoutPathOf('early');
const standardPath = checkoutPathOf('standard');
const availabilityPath = `**/offline/availability/${slug}`;
const pay = (page: Page) => page.getByRole('button', { name: /^Pay / });
const screen = (page: Page) => page.getByRole('main');
const line = (page: Page) => page.getByTestId('availability');
const follow = (page: Page) => page.getByTestId('sold-out-follow');
const placesWords = (page: Page) =>
  screen(page).getByText(/places? left|limited places/i);
const expectLimited = async (page: Page) => {
  await expect(line(page)).toHaveAttribute('data-state', 'limited');
  await expect(line(page)).toBeHidden();
};
const expectLeft = async (page: Page) => {
  await expect(line(page)).toHaveAttribute('data-state', 'left');
  await expect(line(page)).toBeHidden();
};
const expectSoldOut = async (page: Page) => {
  await expect(line(page)).toHaveAttribute('data-state', 'sold-out');
  await expect(line(page)).toBeVisible();
  await expect(line(page)).toHaveText('Sold out');
};
const { hosts } = (
  JSON.parse(
    readFileSync(
      path.resolve(import.meta.dirname, '../../src/content/site.json'),
      'utf8',
    ),
  ) as {
    contact: { hosts: { name: string; label: string; instagram: string }[] };
  }
).contact;

async function buy(page: Page) {
  await page.goto('/');
  await page.getByTestId('buy-link').click();
  await expect(page).toHaveURL(toEndWith(checkoutPath));
}

const escaped = (path: string) => path.replace(/[?]/g, '\\?');
const toEndWith = (path: string) => new RegExp(`${escaped(path)}$`);

const answer = (limit: number, count: number, over: object = {}) => ({
  kind: 'known',
  limit,
  count,
  left: Math.max(0, limit - count),
  soldOut: count >= limit,
  readAt: new Date().toISOString(),
  ...over,
});

const settle = (page: Page) =>
  page.evaluate(async () => {
    await fetch(location.href, { cache: 'no-store' });
    await new Promise<void>((resolve) => {
      queueMicrotask(resolve);
    });
  });

test.describe('journeys that start at the page and press the buy link', () => {
  test('paid: the buyer lands on the thanks address and is charged once', async ({
    page,
    baseURL,
  }) => {
    await buy(page);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
    await pay(page).click();
    await page.waitForURL((url) =>
      url.href.startsWith(redirectPrefix(baseURL)),
    );
    const state = await control(page);
    expect(state.charges.map((c) => [c.amount, c.tier])).toEqual([
      [workshop.earlyBird?.price, 'early'],
    ]);
    expect(state.places.sold).toBe(1);
  });

  test('declined: the buyer sees the message, can try again and is not charged', async ({
    page,
    context,
    baseURL,
  }) => {
    await choosePath(context, baseURL, 'decline');
    await buy(page);
    await pay(page).click();
    await expect(screen(page)).toHaveAttribute('data-screen', 'declined');
    await expect(page.getByRole('alert')).toContainText('declined');
    await expect(pay(page)).toBeVisible();
    const state = await control(page);
    expect(state.charges).toEqual([]);
    expect(state.places.sold).toBe(0);
  });

  test('cancelled: the Back link returns to the page and nothing is charged', async ({
    page,
    baseURL,
  }) => {
    await buy(page);
    await page.getByTestId('back').click();
    await expect(page).toHaveURL(`${site(baseURL)}/`);
    await expect(page.getByTestId('buy-link')).toBeVisible();
    expect((await control(page)).charges).toEqual([]);
  });

  test('expired session: the buyer sees the message and cannot pay', async ({
    page,
    context,
    baseURL,
  }) => {
    await choosePath(context, baseURL, 'expired');
    await buy(page);
    await expect(screen(page)).toHaveAttribute('data-screen', 'expired');
    await expect(page.getByRole('button')).toHaveCount(0);
    expect((await control(page)).charges).toEqual([]);
  });

  test('sold out: the page flips to sold out at the last place and the buyer after it is refused', async ({
    page,
  }) => {
    await leaveOneEarlyPlace(page);
    await page.goto('/');
    await expectLeft(page);
    await page.getByTestId('buy-link').click();
    await pay(page).click();
    await expect(page).toHaveURL(/\/thanks\//);
    expect((await control(page)).places).toEqual({
      capacity,
      sold: capacity,
      left: 0,
    });
    await page.goto('/');
    await expectSoldOut(page);
    await page.getByTestId('buy-link').click();
    await expect(screen(page)).toHaveAttribute('data-screen', 'sold-out');
    await expect(page.getByRole('button')).toHaveCount(0);
    await page.goto(checkoutPath);
    await expect(screen(page)).toHaveAttribute('data-screen', 'sold-out');
    await expect(page.getByRole('button')).toHaveCount(0);
    await page.goto(standardPath);
    await expect(screen(page)).toHaveAttribute('data-screen', 'sold-out');
    await expect(page.getByText(`${title} is sold out.`)).toBeVisible();
    await expect(page.getByRole('button')).toHaveCount(0);
    expect((await control(page)).charges).toHaveLength(1);
  });

  test('two buyers at the last place on the same link: exactly one pays and the other is refused', async ({
    page,
    context,
  }) => {
    await leaveOneEarlyPlace(page);
    const other = await context.newPage();
    await buy(page);
    await buy(other);
    await Promise.all([pay(page).click(), pay(other).click()]);
    const pages = [page, other];
    await expect
      .poll(async () => ({
        paid: pages.filter((p) => p.url().includes('/thanks/')).length,
        refused: await Promise.all(
          pages.map((p) => screen(p).getAttribute('data-screen')),
        ).then((all) => all.filter((name) => name === 'sold-out').length),
      }))
      .toEqual({ paid: 1, refused: 1 });
    const state = await control(page);
    expect(state.charges).toHaveLength(1);
    expect(state.places.sold).toBe(capacity);
  });

  test('three buyers for the last two places across both tiers: two pay, one is refused, never more than the capacity', async ({
    page,
    context,
  }) => {
    await sell(page, capacity - 2, 'early');
    await runJob(page);
    const second = await context.newPage();
    const third = await context.newPage();
    await page.goto(checkoutPath);
    await second.goto(checkoutPath);
    await third.goto(standardPath);
    const buyers = [page, second, third];
    await Promise.all(buyers.map((p) => pay(p).click()));
    await expect
      .poll(async () => ({
        paid: buyers.filter((p) => p.url().includes('/thanks/')).length,
        refused: await Promise.all(
          buyers.map((p) => screen(p).getAttribute('data-screen')),
        ).then((all) => all.filter((name) => name === 'sold-out').length),
      }))
      .toEqual({ paid: 2, refused: 1 });
    const state = await control(page);
    expect(state.places.sold).toBe(capacity);
    expect(state.charges.map((c) => c.tier).sort()).toEqual([
      'early',
      'standard',
    ]);
  });

  test('the live line follows the sales of both links', async ({ page }) => {
    await sell(page, 3, 'early');
    await sell(page, 1, 'standard');
    await page.clock.install({ time: new Date() });
    await page.goto('/');
    await expectLeft(page);
  });

  test('a buyer holding the early link after the cut-off is stopped with the message that points at the page', async ({
    page,
  }) => {
    await buy(page);
    await control(page, { action: 'setNow', epoch: deadline + 60 });
    await runJob(page);
    await pay(page).click();
    await expect(screen(page)).toHaveAttribute('data-screen', 'sold-out');
    await expect(page.getByText(EARLY_ENDED_MESSAGE)).toBeVisible();
    await expect(page.getByRole('button')).toHaveCount(0);
    expect((await control(page)).charges).toEqual([]);
  });
});

test.describe('the page never prints a places count or a limited places promise', () => {
  test('with JavaScript on, when the availability answer fails', async ({
    page,
  }) => {
    await page.route(availabilityPath, (route) =>
      route.fulfill({ status: 500, body: 'boom' }),
    );
    await page.clock.install({ time: new Date() });
    await page.goto('/');
    await expectLimited(page);
    await expect(placesWords(page)).toHaveCount(0);
  });

  test('with JavaScript on, while the availability answer is awaited', async ({
    page,
  }) => {
    await page.route(availabilityPath, () => undefined);
    await page.goto('/');
    await expect(placesWords(page)).toHaveCount(0);
  });

  test.describe('with JavaScript off', () => {
    test.use({ javaScriptEnabled: false });

    test('the words do not appear', async ({ page }) => {
      await page.goto('/');
      await expect(placesWords(page)).toHaveCount(0);
    });
  });
});

test.describe('a sold out line points to the hosts', () => {
  const closedAnswer = (readAt = new Date().toISOString()) => ({
    kind: 'closed',
    readAt,
  });

  test('a fresh closed answer says sold out and links the hosts', async ({
    page,
  }) => {
    await page.route(availabilityPath, (route) =>
      route.fulfill({ json: closedAnswer() }),
    );
    await page.clock.install({ time: new Date() });
    await page.goto('/');
    await expectSoldOut(page);
    await expect(follow(page)).toBeVisible();
    await expect(follow(page)).toHaveText(
      /^Follow \S.* on Instagram for the next workshop\.$/,
    );
    for (const host of hosts) {
      const anchor = follow(page).getByRole('link', { name: host.label });
      await expect(anchor).toHaveText(host.name);
      await expect(anchor).toHaveAttribute('href', host.instagram);
      await expect(anchor).toHaveAttribute('target', '_blank');
    }
    await expect(follow(page).getByRole('link')).toHaveCount(hosts.length);
    await expect(page.getByTestId('buy-link')).toHaveAttribute(
      'href',
      standardPath,
    );
    await expect(page.getByTestId('buy-link-ticket')).toHaveAttribute(
      'href',
      standardPath,
    );
    await expect(page.getByTestId('standard-fallback')).toBeHidden();
  });

  test('a stale closed answer goes back to limited places and hides the links', async ({
    page,
  }) => {
    await page.route(availabilityPath, (route) =>
      route.fulfill({
        json: closedAnswer(new Date(Date.now() - 31_000).toISOString()),
      }),
    );
    await page.clock.install({ time: new Date() });
    await page.goto('/');
    await expectLimited(page);
    await expect(follow(page)).toBeHidden();
  });

  test('the links go away when the line leaves sold out', async ({ page }) => {
    await page.route(availabilityPath, (route) =>
      route.fulfill({ json: closedAnswer() }),
    );
    await page.clock.install({ time: new Date() });
    await page.goto('/');
    await expect(follow(page)).toBeVisible();
    await page.clock.fastForward(31_000);
    await expectLimited(page);
    await expect(follow(page)).toBeHidden();
  });

  test('a fresh read at the limit shows the links too', async ({ page }) => {
    await page.route(availabilityPath, (route) =>
      route.fulfill({ json: answer(capacity, capacity) }),
    );
    await page.clock.install({ time: new Date() });
    await page.goto('/');
    await expectSoldOut(page);
    await expect(follow(page)).toBeVisible();
    await expect(follow(page).getByRole('link')).toHaveCount(hosts.length);
  });

  test('places left show no links', async ({ page }) => {
    await control(page, { action: 'sell', places: 4 });
    await page.clock.install({ time: new Date() });
    await page.goto('/');
    await expectLeft(page);
    await expect(follow(page)).toBeHidden();
  });
});

test.describe('the buy control needs no script', () => {
  test.describe('with JavaScript off', () => {
    test.use({ javaScriptEnabled: false });

    test('pressing the link reaches checkout and the page still says limited places', async ({
      page,
    }) => {
      await page.goto('/');
      await expectLimited(page);
      await page.getByTestId('buy-link').click();
      await expect(page).toHaveURL(toEndWith(checkoutPath));
      await expect(screen(page)).toHaveAttribute('data-screen', 'pay');
      await expect(page.getByTestId('tier')).toHaveText('(early price)');
    });

    test('the page says buying means agreeing to the terms, with a link to them, beside both buy controls', async ({
      page,
    }) => {
      await page.goto('/');
      for (const id of ['terms-note', 'terms-note-ticket']) {
        const note = page.getByTestId(id);
        await expect(note).toContainText('Buying means you agree to the');
        await expect(note.getByRole('link', { name: 'terms' })).toHaveAttribute(
          'href',
          '/terms/',
        );
      }
    });
  });

  test('the server sends the link to the early link with its address already in it', async ({
    page,
  }) => {
    const html = await (await page.request.get('/')).text();
    expect(html).toMatch(
      new RegExp(
        `<a[^>]*data-testid="buy-link"[^>]*href="${escaped(checkoutPath)}"`,
      ),
    );
  });

  const broken = [
    {
      name: 'answers 500',
      handle: (route: import('@playwright/test').Route) =>
        route.fulfill({ status: 500, body: 'boom' }),
    },
    {
      name: 'aborts the request',
      handle: (route: import('@playwright/test').Route) =>
        route.abort('timedout'),
    },
    {
      name: 'answers text that is not JSON',
      handle: (route: import('@playwright/test').Route) =>
        route.fulfill({ status: 200, body: '<html>not json</html>' }),
    },
    {
      name: 'answers a negative limit',
      handle: (route: import('@playwright/test').Route) =>
        route.fulfill({
          json: answer(-1, 0),
        }),
    },
    {
      name: 'answers a count that is not a number',
      handle: (route: import('@playwright/test').Route) =>
        route.fulfill({
          json: answer(10, 0, { count: 'x' }),
        }),
    },
    {
      name: 'answers a left that disagrees with the limit and the count',
      handle: (route: import('@playwright/test').Route) =>
        route.fulfill({ json: answer(10, 4, { left: 9 }) }),
    },
    {
      name: 'answers a sold out flag that disagrees with the count',
      handle: (route: import('@playwright/test').Route) =>
        route.fulfill({ json: answer(10, 4, { soldOut: true }) }),
    },
    {
      name: 'answers without a read time',
      handle: (route: import('@playwright/test').Route) =>
        route.fulfill({
          json: answer(10, 4, { readAt: undefined }),
        }),
    },
    {
      name: 'never answers',
      handle: () => new Promise<void>(() => undefined),
    },
  ];

  for (const { name, handle } of broken) {
    test(`when the availability address ${name}, the link still reaches checkout and the page says limited places`, async ({
      page,
    }) => {
      await page.route(availabilityPath, handle);
      await page.goto('/');
      await expectLimited(page);
      await buy(page);
      await expect(screen(page)).toHaveAttribute('data-screen', 'pay');
    });
  }

  test('on a slow network the link works before the availability answer arrives', async ({
    page,
  }) => {
    let asked = false;
    await page.route(availabilityPath, () => {
      asked = true;
      return new Promise<void>(() => undefined);
    });
    await page.goto('/');
    await expect.poll(() => asked).toBe(true);
    await expectLimited(page);
    await page.getByTestId('buy-link').click();
    await expect(page).toHaveURL(toEndWith(checkoutPath));
    await expect(screen(page)).toHaveAttribute('data-screen', 'pay');
  });
});

test.describe('the availability line follows what the page may promise', () => {
  test('a fresh known read with places left prints no count', async ({
    page,
  }) => {
    await control(page, { action: 'sell', places: 4 });
    await page.clock.install({ time: new Date() });
    await page.goto('/');
    await expectLeft(page);
  });

  test('a failed read keeps limited places and never says sold out', async ({
    page,
  }) => {
    await control(page, { action: 'sell', places: capacity - 1 });
    await page.route(availabilityPath, (route) =>
      route.fulfill({ status: 500, body: 'boom' }),
    );
    await page.clock.install({ time: new Date() });
    await page.goto('/');
    await expectLimited(page);
    await page.clock.fastForward(31_000);
    await expectLimited(page);
    await expect(line(page)).toBeHidden();
  });

  test('a known read older than 30 seconds goes back to limited places', async ({
    page,
  }) => {
    await control(page, { action: 'sell', places: 4 });
    await page.clock.install({ time: new Date() });
    await page.goto('/');
    await expectLeft(page);
    await page.clock.fastForward(25_000);
    await expectLeft(page);
    await page.clock.fastForward(10_000);
    await expectLimited(page);
  });

  test('a fresh known read at the limit says sold out', async ({ page }) => {
    await page.route(availabilityPath, (route) =>
      route.fulfill({ json: answer(capacity, capacity) }),
    );
    await page.clock.install({ time: new Date() });
    await page.goto('/');
    await expectSoldOut(page);
    await expect(page.getByTestId('buy-link')).toHaveAttribute(
      'href',
      standardPath,
    );
    await expect(page.getByTestId('buy-link-ticket')).toHaveAttribute(
      'href',
      standardPath,
    );
    await expect(page.getByTestId('standard-fallback')).toBeHidden();
  });

  test('an answer read more than 30 seconds ago is limited places even when it just arrived', async ({
    page,
  }) => {
    await page.route(availabilityPath, (route) =>
      route.fulfill({
        json: answer(capacity, capacity, {
          readAt: new Date(Date.now() - 31_000).toISOString(),
        }),
      }),
    );
    await page.clock.install({ time: new Date() });
    await page.goto('/');
    await expectLimited(page);
  });

  test('an answer read more than 5 seconds in the future is limited places', async ({
    page,
  }) => {
    await page.route(availabilityPath, (route) =>
      route.fulfill({
        json: answer(capacity, capacity, {
          readAt: new Date(Date.now() + 6_000).toISOString(),
        }),
      }),
    );
    await page.clock.install({ time: new Date() });
    await page.goto('/');
    await expectLimited(page);
  });

  test('an error status with a valid-looking body is still limited places', async ({
    page,
  }) => {
    await page.route(availabilityPath, (route) =>
      route.fulfill({ status: 500, json: answer(capacity, 4) }),
    );
    await page.clock.install({ time: new Date() });
    await page.goto('/');
    await expectLimited(page);
    await settle(page);
    await expectLimited(page);
  });

  test('an older answer that arrives late does not replace a newer one', async ({
    page,
  }) => {
    const held: (() => Promise<void>)[] = [];
    let asked = 0;
    await page.route(availabilityPath, async (route) => {
      asked += 1;
      if (asked === 1) {
        held.push(() => route.fulfill({ json: answer(capacity, capacity) }));
        return;
      }
      await route.fulfill({ json: answer(capacity, capacity - 3) });
    });
    await page.clock.install({ time: new Date() });
    await page.goto('/');
    await expect.poll(() => held.length).toBe(1);
    await page.evaluate(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await expectLeft(page);
    await held[0]?.();
    await settle(page);
    await expectLeft(page);
  });

  test('coming back to the tab asks again', async ({ page }) => {
    let pageAhead = 0;
    await page.route(availabilityPath, async (route) => {
      const real = await route.fetch();
      const body = (await real.json()) as { readAt: string };
      body.readAt = new Date(Date.now() + pageAhead).toISOString();
      await route.fulfill({ response: real, json: body });
    });
    await page.clock.install({ time: new Date() });
    await page.goto('/');
    await expectLeft(page);
    await control(page, { action: 'sell', places: 2 });
    await page.clock.fastForward(31_000);
    pageAhead = 31_000;
    await expectLimited(page);
    await page.evaluate(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await expectLeft(page);
  });
});
