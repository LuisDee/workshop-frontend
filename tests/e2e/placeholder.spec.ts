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
  const dollars = (minor: number) => `$${String(minor / 100)}`;
  expect(
    text.includes(dollars(file.price)) ||
      text.includes(dollars(file.earlyBird?.price ?? file.price)),
    'the ticket price today',
  ).toBe(true);
  await expect(page.getByTestId('workshop-early-bird')).toHaveCount(1);
});

test('the page has no accessibility violations', async ({ page }) => {
  await page.goto('/');
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});
