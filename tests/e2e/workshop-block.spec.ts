import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { IPHONES, slugOf } from '../../scripts/phones.mjs';
import { test, expect } from './fixtures';

const RUNS_ON = ['offline-desktop', `phone-${slugOf('iPhone 17')}`];
if (!IPHONES.includes('iPhone 17')) {
  throw new Error('the phone matrix has no iPhone 17');
}

test.beforeEach(({}, info) => {
  test.skip(
    !RUNS_ON.includes(info.project.name),
    'the workshop block journeys run on the desktop and one WebKit phone only',
  );
});

interface WorkshopFile {
  title: string;
  start: { zone: string };
  venue: { name: string };
  price: number;
  currency: string;
  earlyBird: { price: number };
}

const file = JSON.parse(
  readFileSync('src/content/workshops/beginner-heels-workshop.json', 'utf8'),
) as WorkshopFile;

const money = (minorUnits: number) =>
  `$${(minorUnits / 100).toFixed(2)} ${file.currency}`;

const states = [
  { path: 'open', wording: 'Limited places' },
  { path: 'few-left', wording: '3 places left' },
  { path: 'sold-out', wording: 'Sold out' },
  { path: 'unknown', wording: 'Limited places' },
  { path: 'draft', wording: 'Tickets are not on sale yet' },
  {
    path: 'cancelled',

    wording: 'This workshop is cancelled',
  },
  { path: 'closed', wording: 'Ticket sales have closed' },
] as const;

const plain = (text: string) =>
  text.replace(new RegExp('[\u202f\u2009\u00a0]', 'g'), ' ');

for (const javaScriptEnabled of [true, false]) {
  test.describe(`with JavaScript ${javaScriptEnabled ? 'on' : 'off'}`, () => {
    test.use({ javaScriptEnabled });

    for (const { path, wording } of states) {
      test(`the ${path} state reads its words and shows the facts at load`, async ({
        page,
      }) => {
        await page.goto(`/offline/workshop-block/${path}/`);
        await expect(page.getByTestId('workshop-title')).toHaveText(file.title);
        await expect(page.getByTestId('workshop-state')).toHaveText(wording);
        await expect(page.getByTestId('workshop-zone')).toHaveText(
          file.start.zone,
        );
        await expect(page.getByTestId('workshop-venue')).toHaveText(
          `${file.venue.name}, address to be confirmed`,
        );
        const when = page.getByTestId('workshop-when');
        await expect(when).toContainText('Saturday, January 23, 2027');
        await expect(when).toContainText('PST');
        await expect(when).toHaveAttribute('datetime', /^2027-01-23T12:00/);
        for (const id of [
          'workshop-title',
          'workshop-when',
          'workshop-zone',
          'workshop-venue',
          'workshop-price',
          'workshop-state',
        ]) {
          await expect(page.getByTestId(id)).toBeVisible();
        }
      });
    }
  });
}

for (const { path } of states.filter((state) => state.path !== 'closed')) {
  test(`the ${path} state shows the standard price and the early-bird price with its deadline`, async ({
    page,
  }) => {
    await page.goto(`/offline/workshop-block/${path}/`);
    await expect(page.getByTestId('workshop-price')).toHaveText(
      money(file.price),
    );
    const sentence = page.getByTestId('workshop-early-bird');
    await expect(sentence).toContainText(
      `Early-bird price ${money(file.earlyBird.price)} until`,
    );
    await expect(sentence).toContainText(`then ${money(file.price)}.`);
    await expect(sentence).toContainText('PST');
  });
}

test('after the deadline the sentence with both prices and the deadline is still true and still there', async ({
  page,
}) => {
  await page.goto('/offline/workshop-block/closed/');
  await expect(page.getByTestId('workshop-price')).toHaveText(
    money(file.price),
  );
  const sentence = page.getByTestId('workshop-early-bird');
  await expect(sentence).toContainText(
    `Early-bird price ${money(file.earlyBird.price)} until`,
  );
  await expect(sentence).toContainText(`then ${money(file.price)}.`);
});

test.describe('whatever the browser locale and zone', () => {
  test.use({ locale: 'de-DE', timezoneId: 'Asia/Tokyo' });

  test('the words and the venue zone match an English visitor in Los Angeles', async ({
    page,
    browser,
  }) => {
    await page.goto('/offline/workshop-block/open/');
    const home = await browser.newContext({
      locale: 'en-US',
      timezoneId: file.start.zone,
    });
    const homePage = await home.newPage();
    await homePage.goto(
      new URL('/offline/workshop-block/open/', page.url()).href,
    );
    const ids = [
      'workshop-when',
      'workshop-zone',
      'workshop-venue',
      'workshop-price',
      'workshop-early-bird',
      'workshop-state',
    ];
    for (const id of ids) {
      const there = plain(await page.getByTestId(id).innerText());
      const here = plain(await homePage.getByTestId(id).innerText());
      expect(there, id).toBe(here);
    }
    await expect(page.getByTestId('workshop-zone')).toHaveText(file.start.zone);
    await expect(page.getByTestId('workshop-when')).toContainText('PST');
    await home.close();
  });
});

test.describe('accessibility', () => {
  for (const { path } of states) {
    test(`the ${path} state has no accessibility violations`, async ({
      page,
    }) => {
      await page.goto(`/offline/workshop-block/${path}/`);
      const results = await new AxeBuilder({ page }).analyze();
      expect(results.violations).toEqual([]);
    });
  }
});

test('the home page carries the same block with the buy link in its slot', async ({
  page,
}) => {
  await page.goto('/');
  const block = page.getByRole('region', { name: file.title });
  await expect(block.getByTestId('workshop-state')).toHaveText(
    'Tickets are not on sale yet',
  );
  await expect(block.getByTestId('buy-link')).toBeVisible();
  expect(plain(await block.getByTestId('workshop-price').innerText())).toMatch(
    /^\$\d+\.\d{2} USD$/,
  );
});
