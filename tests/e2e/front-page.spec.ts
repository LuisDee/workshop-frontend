import { readFileSync } from 'node:fs';
import { test, expect } from './fixtures';

interface WorkshopFile {
  slug: string;
  title: string;
  hosts: string[];
  price: number;
  start: { at: string };
  earlyBird?: { price: number };
  venue: { name: string };
}
const file = JSON.parse(
  readFileSync('src/content/workshops/beginner-heels-workshop.json', 'utf8'),
) as WorkshopFile;
if (file.earlyBird === undefined) {
  throw new Error('the workshop file needs an early bird for this page test');
}
const earlyPrice = file.earlyBird.price;
const [, , startDay = ''] = file.start.at.slice(0, 10).split('-');
const dayNumber = Number(startDay);
const suffix = { 1: 'st', 2: 'nd', 3: 'rd' }[dayNumber % 10] ?? 'th';
const dollars = (minorUnits: number) => `$${(minorUnits / 100).toFixed(2)}`;

function checkFacts() {
  test('keeps a non-production build out of search indexes', async ({
    request,
  }) => {
    const html = await (await request.get('/')).text();
    expect(html).toMatch(/<meta name="robots" content="noindex"/);
  });

  test('shows the title, date, hosts, price and venue from the content file', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      file.title,
    );
    const main = page.getByRole('main');
    await expect(main).toContainText(`${String(dayNumber)}${suffix} Jan`);
    await expect(main).toContainText(file.hosts.join(' & '));
    await expect(main).toContainText(dollars(file.price));
    await expect(main).toContainText(dollars(earlyPrice));
    await expect(main).toContainText(file.venue.name);
  });

  test('both buy controls are plain links to the checkout', async ({
    page,
  }) => {
    await page.goto('/');
    const href = `/offline/checkout/${file.slug}`;
    for (const id of ['buy-link', 'buy-link-band']) {
      const link = page.getByTestId(id);
      await expect(link).toHaveJSProperty('tagName', 'A');
      await expect(link).toHaveAttribute('href', href);
    }
  });
}

test.describe('front page', () => {
  checkFacts();

  test.describe('with JavaScript off', () => {
    test.use({ javaScriptEnabled: false });
    checkFacts();

    test('the buy link is usable and no video has started', async ({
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
    });
  });
});
