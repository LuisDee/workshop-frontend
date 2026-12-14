import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { CANCEL_PATH, desiredFrom, tierOf } from '../../src/stripe/desired';
import { workshopSchema } from '../../src/lib/content-schema';
import { test, expect } from './fixtures';

interface WorkshopFile {
  title: string;
  start: { at: string; zone: string };
  end: { at: string; zone: string };
  venue: { name: string; address: string };
}

const raw: unknown = JSON.parse(
  readFileSync('src/content/workshops/beginner-heels-workshop.json', 'utf8'),
);
const file = raw as WorkshopFile;
const site = JSON.parse(readFileSync('src/content/site.json', 'utf8')) as {
  contact: { email: string };
};

const EXPECTED_HEADERS = {
  'content-security-policy': "frame-ancestors 'none'",
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy':
    'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
};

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

const pages = [
  { name: 'success', path: '/thanks/', status: 200 },
  { name: 'cancelled', path: '/cancelled/', status: 200 },
  { name: 'not found', path: '/no-such-page', status: 404 },
];

for (const { name, path, status } of pages) {
  test.describe(`${name} page`, () => {
    test('answers with the right status and the standard headers', async ({
      request,
    }) => {
      const response = await request.get(path);
      expect(response.status()).toBe(status);
      const headers = response.headers();
      for (const [header, value] of Object.entries(EXPECTED_HEADERS)) {
        expect(headers[header], header).toBe(value);
      }
    });

    test('asks search engines not to index it', async ({ request }) => {
      const html = await (await request.get(path)).text();
      expect(html).toMatch(/<meta[^>]*name="robots"[^>]*content="[^"]*noindex/);
    });

    test('has no accessibility violations', async ({ page }) => {
      await page.goto(path);
      const results = await new AxeBuilder({ page }).analyze();
      expect(results.violations).toEqual([]);
    });

    test.describe('with JavaScript off', () => {
      test.use({ javaScriptEnabled: false });

      test('shows the heading and the contact link', async ({ page }) => {
        await page.goto(path);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        const contact = page.getByRole('link', { name: /contact/i });
        await expect(contact).toBeVisible();
        await expect(contact).toHaveAttribute('href', site.contact.email);
      });
    });
  });
}

test.describe('success page words', () => {
  test('shows the workshop facts from the content file', async ({ page }) => {
    await page.goto('/thanks/');
    const text = (await page.getByRole('main').innerText()).replace(
      /\s+/g,
      ' ',
    );
    expect(text).toContain(file.title);
    expect(text).toContain(longDate(file.start.at));
    expect(text).toContain(clock(file.start.at));
    expect(text).toContain(clock(file.end.at));
    expect(text).toContain(file.venue.name);
    expect(text.toLowerCase()).toContain('address to be confirmed');
    expect(text.toLowerCase()).toContain('receipt');
    expect(text.toLowerCase()).toContain('stripe');
  });

  test('claims nothing about the payment and ignores the session id', async ({
    page,
  }) => {
    await page.goto('/thanks/?session_id=cs_test_abc');
    const body = (await page.getByRole('main').innerText()).toLowerCase();
    for (const word of ['confirmed', 'successful', 'order']) {
      expect(body.replace('address to be confirmed', '')).not.toContain(word);
    }
    expect(await page.content()).not.toContain('cs_test_abc');
  });
});

test.describe('cancelled page words', () => {
  test('does not claim that nothing was charged and offers the way back', async ({
    page,
  }) => {
    await page.goto('/cancelled/');
    const body = (await page.getByRole('main').innerText()).toLowerCase();
    for (const phrase of ['no charge', 'not charged', 'nothing was charged']) {
      expect(body).not.toContain(phrase);
    }
    await expect(page.getByRole('link', { name: /ticket/i })).toHaveAttribute(
      'href',
      '/',
    );
  });
});

test.describe('the pages Stripe sends a buyer to exist', () => {
  const standard = tierOf(
    desiredFrom(
      workshopSchema.parse({
        ...(raw as object),
      }),
      'http://localhost:4321',
      new Date(),
    ),
    'standard',
  );
  if (standard === undefined) throw new Error('no standard link is wanted');
  const link = standard.link;
  const urls = {
    success: link.redirectUrl,
    cancel: `http://localhost:4321${CANCEL_PATH}`,
  };
  for (const [which, url] of Object.entries(urls)) {
    test(`the ${which} URL resolves with a 200`, async ({ request }) => {
      const { pathname } = new URL(url);
      const response = await request.get(pathname);
      expect(response.status()).toBe(200);
    });
  }
});
