import { readFileSync } from 'node:fs';
import { Temporal } from 'temporal-polyfill';
import AxeBuilder from '@axe-core/playwright';
import { test, expect } from './fixtures';

interface WorkshopFile {
  title: string;
  start: { at: string; zone: string };
  end: { at: string; zone: string };
  price: number;
  currency: string;
  earlyBird?: { price: number; deadline: { at: string; zone: string } };
}

const file = JSON.parse(
  readFileSync('src/content/workshops/beginner-heels-workshop.json', 'utf8'),
) as WorkshopFile;

const early = file.earlyBird;
if (early === undefined) {
  throw new Error('the workshop file needs an early bird for this page test');
}
const earlyOpen =
  Date.now() <=
  Temporal.PlainDateTime.from(early.deadline.at).toZonedDateTime(
    early.deadline.zone,
  ).epochMilliseconds;
const tier = earlyOpen ? 'early' : 'standard';
const owed = earlyOpen ? early.price : file.price;
const dollars = (minor: number) => `$${String(minor / 100)}`;
const zoneName =
  new Intl.DateTimeFormat('en-US', {
    timeZone: file.start.zone,
    timeZoneName: 'short',
  })
    .formatToParts(
      Temporal.PlainDateTime.from(file.start.at).toZonedDateTime(
        file.start.zone,
      ).epochMilliseconds,
    )
    .find((part) => part.type === 'timeZoneName')?.value ?? file.start.zone;
const zoneRow = `Time (${zoneName})`;

test('the page shows the workshop facts from the content file', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(file.title);
  const text = (await page.getByRole('main').innerText()).replace(
    /[\u202f\u2009\u00a0]/g,
    ' ',
  );
  const start = Temporal.PlainDateTime.from(file.start.at);
  const end = Temporal.PlainDateTime.from(file.end.at);
  const hour12 = (hour: number) => String(hour % 12 === 0 ? 12 : hour % 12);
  expect(text).toContain(
    `${start.toPlainDate().toLocaleString('en-GB', { weekday: 'long' })} ${String(start.day)} ${start.toPlainDate().toLocaleString('en-GB', { month: 'long' })} ${String(start.year)}`,
  );
  expect(text).toContain(`${hour12(start.hour)} – ${hour12(end.hour)} PM`);
  const price = page.getByTestId('price-today');
  await expect(price).toHaveAttribute('data-tier', tier);
  expect((await price.innerText()).replace(/\s+/g, ' ').trim()).toBe(
    `${dollars(owed)} ${file.currency}`,
  );
  const sentence = page.getByTestId('workshop-early-bird');
  await expect(sentence).toHaveCount(1);
  const words = (await sentence.allInnerTexts()).join(' ').replace(/\s+/g, ' ');
  expect(words === 'Early bird has sold out.').toBe(!earlyOpen);
  expect(words.includes(`${dollars(early.price)}.00 ${file.currency}`)).toBe(
    earlyOpen,
  );
  expect(words.includes(`${dollars(file.price)}.00 ${file.currency}`)).toBe(
    earlyOpen,
  );
  await expect(page.getByRole('main').getByText(zoneRow)).toHaveCount(1);
});

test('the page has no accessibility violations', async ({ page }) => {
  await page.goto('/');
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});
