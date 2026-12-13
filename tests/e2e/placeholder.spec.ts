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

const months = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const weekdays = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];
const symbols: Record<string, string> = { USD: '$', EUR: '€', GBP: '£' };

function parts(at: string) {
  const [date = '', time = ''] = at.split('T');
  const [year = 0, month = 0, day = 0] = date.split('-').map(Number);
  const [hour = 0, minute = 0] = time.split(':').map(Number);
  return { year, month, day, hour, minute };
}

function longDate(at: string) {
  const { year, month, day } = parts(at);
  const weekday =
    weekdays[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
  return `${weekday ?? ''}, ${months[month - 1] ?? ''} ${String(day)}, ${String(year)}`;
}

function clock(at: string) {
  const { hour, minute } = parts(at);
  const h = hour % 12 === 0 ? 12 : hour % 12;
  return `${String(h)}:${String(minute).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`;
}

function money(minorUnits: number, currency: string) {
  const whole = String(Math.floor(minorUnits / 100)).replace(
    /\B(?=(\d{3})+(?!\d))/g,
    ',',
  );
  const cents = String(minorUnits % 100).padStart(2, '0');
  return `${symbols[currency] ?? ''}${whole}.${cents}`;
}

const earlyBirdOpen =
  file.earlyBird !== undefined &&
  Date.now() <=
    Temporal.PlainDateTime.from(file.earlyBird.deadline.at).toZonedDateTime(
      file.earlyBird.deadline.zone,
    ).epochMilliseconds;

const earlyBirdLine = file.earlyBird
  ? `Early bird ${money(file.earlyBird.price, file.currency)} until ${longDate(file.earlyBird.deadline.at)}, ${clock(file.earlyBird.deadline.at)}`
  : '';

test('the page shows the workshop facts from the content file', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(file.title);
  const text = (await page.getByRole('main').innerText()).replace(/\s+/g, ' ');
  expect(text).toContain(
    `${longDate(file.start.at)}, ${clock(file.start.at)} to ${clock(file.end.at)} (${file.start.zone})`,
  );
  expect(text).toContain(money(file.price, file.currency));
  expect(text.includes('Early bird')).toBe(earlyBirdOpen);
  expect(text).toContain(earlyBirdOpen ? earlyBirdLine : '');
});

test('the page has no accessibility violations', async ({ page }) => {
  await page.goto('/');
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});
