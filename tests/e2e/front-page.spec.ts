import { readFileSync } from 'node:fs';
import { Temporal } from 'temporal-polyfill';
import { test, expect } from './fixtures';
import { stepTitled } from './expect-helpers';

interface WorkshopFile {
  slug: string;
  title: string;
  hosts: string[];
  price: number;
  start: { at: string };
  end: { at: string };
  earlyBird?: {
    price: number;
    places?: number;
    deadline: { at: string; zone: string };
  };
  venue: { name: string; address: string };
  intro: {
    heading: string;
    lead: string;
    highlights: { title: string; description: string }[];
    closing: string;
  };
  whatToExpect: { title: string; description: string }[];
}
const file = JSON.parse(
  readFileSync('src/content/workshops/beginner-heels-workshop.json', 'utf8'),
) as WorkshopFile;
if (file.earlyBird === undefined) {
  throw new Error('the workshop file needs an early bird for this page test');
}
const earlyPrice = file.earlyBird.price;
const { deadline, places } = file.earlyBird;
const earlyOpen =
  Date.now() <=
  Temporal.PlainDateTime.from(deadline.at).toZonedDateTime(deadline.zone)
    .epochMilliseconds;
const day = Temporal.PlainDateTime.from(file.start.at);
const longDate = `${day.toPlainDate().toLocaleString('en-GB', { weekday: 'long' })} ${String(day.day)} ${day.toPlainDate().toLocaleString('en-GB', { month: 'long' })} ${String(day.year)}`;
const dollars = (minorUnits: number) => `$${String(minorUnits / 100)}`;
const where = `${file.venue.name}, ${file.venue.address}`;

function checkFacts() {
  test('shows the title, date, hosts, price and venue from the content file', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      file.title,
    );
    const main = page.getByRole('main');
    await expect(main).toContainText(longDate);
    await expect(main).toContainText(`with ${file.hosts.join(' & ')}`);
    await expect(main).toContainText(dollars(file.price));
    expect((await main.innerText()).includes(dollars(earlyPrice))).toBe(
      earlyOpen,
    );
    await expect(main).toContainText(where);
  });

  test('shows the intro heading, lead, highlights and closing line from the content file', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(
      page.getByRole('heading', { level: 2, name: file.intro.heading }),
    ).toBeVisible();
    await expect(page.getByTestId('intro-lead')).toHaveText(file.intro.lead);
    const points = page.getByTestId('intro-highlight');
    await expect(points).toHaveCount(file.intro.highlights.length);
    await expect(points.getByRole('heading', { level: 3 })).toHaveText(
      file.intro.highlights.map((point) => point.title),
    );
    for (const point of file.intro.highlights) {
      await expect(
        points.filter({
          has: page.getByRole('heading', { level: 3, name: point.title }),
        }),
      ).toContainText(point.description);
    }
    await expect(page.getByTestId('intro-closing')).toHaveText(
      file.intro.closing,
    );
  });

  test('the intro card keeps equal margins inside the screen', async ({
    page,
  }) => {
    await page.goto('/');
    const width = page.viewportSize()?.width ?? 0;
    test.skip(
      width >= 596,
      'wider screens center the card under its 35rem cap',
    );
    const box = await page.getByTestId('intro-panel').boundingBox();
    expect(box).not.toBeNull();
    const left = box?.x ?? 0;
    const right = width - left - (box?.width ?? 0);
    expect(left).toBeGreaterThanOrEqual(18);
    expect(Math.abs(left - right)).toBeLessThanOrEqual(1);
  });

  test('shows every step with its title and paragraph', async ({ page }) => {
    await page.goto('/');
    const steps = page.getByTestId('expect-step');
    await expect(steps).toHaveCount(file.whatToExpect.length);
    for (const step of file.whatToExpect) {
      const item = stepTitled(page, step.title);
      await expect(item).toContainText(step.description);
    }
  });

  test('the ticket leads with what the buyer pays today, the same as the checkout tier', async ({
    page,
  }) => {
    await page.goto('/');
    const today = page.getByTestId('price-today');
    await expect(today).toBeVisible();
    const href = await page.getByTestId('buy-link').getAttribute('href');
    const tier = /tier=(early|standard)$/.exec(href ?? '')?.[1];
    const paid = dollars(tier === 'early' ? earlyPrice : file.price);
    await expect(today).toContainText(paid);
    await expect(page.getByTestId('sale-note')).toContainText(paid);
  });

  test('the intro sits on a glass panel with the ticket card material and 28px corners', async ({
    page,
  }) => {
    await page.goto('/');
    const material = (testId: string) =>
      page.getByTestId(testId).evaluate((el) => {
        const style = getComputedStyle(el);
        return { radius: style.borderRadius, filter: style.backdropFilter };
      });
    const panel = await material('intro-panel');
    const ticket = await material('ticket');
    expect(panel.radius).toBe('28px');
    expect(panel.radius).toBe(ticket.radius);
    expect(panel.filter).not.toBe('none');
  });

  test("the intro card has Steph's lighter blur, faint rim and lilac glow", async ({
    page,
  }) => {
    await page.goto('/');
    const card = await page.getByTestId('intro-panel').evaluate((el) => {
      const style = getComputedStyle(el);
      return {
        filter:
          style.backdropFilter ||
          style.getPropertyValue('-webkit-backdrop-filter'),
        border: style.borderTopColor,
        shadow: style.boxShadow,
      };
    });
    test.skip(card.filter === 'none', 'this browser draws no glass');
    expect(card.filter).toContain('blur(18px)');
    expect(card.border).toBe('rgba(255, 255, 255, 0.14)');
    expect(card.shadow).toContain('rgb(111, 99, 201) 0px 0px 80px -20px');
  });

  test('both buy controls are plain links to the checkout', async ({
    page,
  }) => {
    await page.goto('/');
    const address = new RegExp(
      `^/offline/checkout/${file.slug}\\?tier=(early|standard)$`,
    );
    const hrefs: (string | null)[] = [];
    for (const id of ['buy-link', 'buy-link-ticket']) {
      const link = page.locator(`a[data-testid="${id}"]`);
      await expect(link).toHaveAttribute('href', address);
      hrefs.push(await link.getAttribute('href'));
    }
    expect(hrefs[0]).toBe(hrefs[1]);
  });

  test('shows no count of places and no top bar', async ({ page }) => {
    await page.goto('/');
    const text = await page.getByRole('main').innerText();
    expect(text).not.toMatch(/places? left|\d+ places? sold/i);
    expect(/limited places/i.test(text)).toBe(
      earlyOpen && places !== undefined,
    );
    await expect(page.getByRole('banner')).toHaveCount(0);
    await expect(
      page.getByRole('contentinfo').getByText('Contact us'),
    ).toHaveCount(0);
  });
}

test.describe('front page', () => {
  checkFacts();

  test.describe('with JavaScript off', () => {
    test.use({ javaScriptEnabled: false });
    checkFacts();

    test('the buy link is usable, no video has started and the visitor-time row is not shown', async ({
      page,
    }) => {
      await page.goto('/');
      await expect(page.getByTestId('buy-link')).toBeVisible();
      const loaded = await page.evaluate(
        () =>
          [...document.querySelectorAll('video')].filter(
            (video) => video.readyState > 0,
          ).length,
      );
      expect(loaded).toBe(0);
      await expect(page.getByTestId('your-time-row')).toBeHidden();
    });
  });
});

test.describe('the footage', () => {
  test('is muted and has no sound control', async ({ page }) => {
    await page.goto('/');
    const loudLoops = await page.evaluate(
      () =>
        [...document.querySelectorAll('video')].filter((v) => !v.muted).length,
    );
    expect(loudLoops).toBe(0);
    await expect(page.getByRole('button', { name: /sound|mute/i })).toHaveCount(
      0,
    );
  });

  test.describe('with reduced motion', () => {
    test.use({ reducedMotion: 'reduce' });

    test('no clip plays', async ({ page }) => {
      await page.goto('/');
      await page.evaluate(
        () =>
          new Promise((done) => {
            requestAnimationFrame(() => {
              requestAnimationFrame(() => {
                done(null);
              });
            });
          }),
      );
      const playing = await page.evaluate(
        () =>
          [...document.querySelectorAll('video')].filter((v) => !v.paused)
            .length,
      );
      expect(playing).toBe(0);
    });
  });
});

test.describe('the visitor time', () => {
  test.use({ timezoneId: 'Asia/Tokyo' });

  test('shows the visitor clock when it differs from the venue', async ({
    page,
  }) => {
    await page.goto('/');
    const row = page.getByTestId('your-time-row');
    await expect(row).toBeVisible();
    await expect(row).toContainText(/AM|PM/);
  });
});

test.describe('the visitor time in the venue zone', () => {
  test.use({ timezoneId: 'America/Los_Angeles' });

  test('is not shown', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('your-time-row')).toBeHidden();
  });
});
