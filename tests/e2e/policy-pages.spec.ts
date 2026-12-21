import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { POLICY_LINKS } from '../../src/lib/policy-links';
import { test, expect } from './fixtures';

interface Entry {
  heading: string;
  text: string;
}
interface PageFile {
  id: string;
  title: string;
  lead?: string;
  approved: boolean;
  entries: Entry[];
}
interface WorkshopFile {
  price: number;
  capacity: number;
  earlyBird?: { price: number; deadline: { at: string } };
  start: { at: string };
  venue: { name: string; address: string };
}

const pages = (
  JSON.parse(readFileSync('src/content/policies.json', 'utf8')) as {
    documents: PageFile[];
  }
).documents;

const workshop = JSON.parse(
  readFileSync('src/content/workshops/beginner-heels-workshop.json', 'utf8'),
) as WorkshopFile;

const dollars = (minor: number) =>
  `${String(Math.floor(minor / 100))}.${String(minor % 100).padStart(2, '0')}`;
const monthNames = [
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
const monthDay = (at: string) => {
  const [, month = 0, day = 0] = at.split('T')[0]?.split('-').map(Number) ?? [];
  return `${monthNames[month - 1] ?? ''} ${String(day)}`;
};

const siteName = (
  JSON.parse(readFileSync('src/content/site.json', 'utf8')) as { name: string }
).name;

const forbidden = [
  dollars(workshop.price),
  ...(workshop.earlyBird ? [dollars(workshop.earlyBird.price)] : []),
  monthDay(workshop.start.at),
  ...(workshop.earlyBird ? [monthDay(workshop.earlyBird.deadline.at)] : []),
  workshop.start.at.slice(0, 4),
  workshop.venue.name,
  workshop.venue.address,
];

const HEADERS = {
  'content-security-policy': "frame-ancestors 'none'",
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy':
    'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
};

function footerLabel(slug: string): string {
  const link = POLICY_LINKS.find((l) => l.id === slug);
  if (!link) throw new Error(`no footer link for ${slug}`);
  return link.label;
}

const wordsOf = (page: PageFile) => [
  ...(page.lead === undefined ? [] : [page.lead]),
  ...page.entries.flatMap((entry) => [entry.heading, entry.text]),
];

const placeholderCount = (page: PageFile) => (page.approved ? 0 : 1);

test('there are four pages: refund, privacy, terms and the FAQ', () => {
  expect(pages.map((page) => page.id).sort()).toEqual([
    'faq',
    'privacy',
    'refund',
    'terms',
  ]);
});

test('the footer on the home page links to every page', async ({ page }) => {
  await page.goto('/');
  const hrefs = await page
    .getByRole('contentinfo')
    .getByRole('link')
    .evaluateAll((all) => all.map((a) => a.getAttribute('href')));
  for (const link of POLICY_LINKS) {
    expect(hrefs).toContain(link.href);
  }
});

for (const entry of pages) {
  test.describe(`/${entry.id}`, () => {
    test('opens from the footer of another page with one h1, landmarks and the file text', async ({
      page,
    }) => {
      await page.goto('/thanks/');
      await page
        .getByRole('contentinfo')
        .getByRole('link', { name: footerLabel(entry.id) })
        .click();
      await expect(page).toHaveURL(new RegExp(`/${entry.id}/?$`));
      await expect(page).toHaveTitle(`${entry.title} | ${siteName}`);
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(
        entry.title,
      );
      await expect(page.getByRole('banner')).toHaveCount(0);
      await expect(page.getByRole('main')).toHaveCount(1);
      await expect(page.getByRole('contentinfo')).toHaveCount(1);
      for (const item of entry.entries) {
        await expect(
          page.getByRole('heading', { level: 2, name: item.heading }),
        ).toBeVisible();
      }
    });

    test('has no accessibility violations', async ({ page }) => {
      await page.goto(`/${entry.id}`);
      const results = await new AxeBuilder({ page }).analyze();
      expect(results.violations).toEqual([]);
    });

    test('marks every owner placeholder and types no workshop fact', async ({
      page,
      request,
    }) => {
      const response = await request.get(`/${entry.id}`);
      expect(response.status()).toBe(200);
      await page.goto(`/${entry.id}`);
      const marks = page.getByText('OWNER TO CONFIRM', { exact: true });
      await expect(marks).toHaveCount(placeholderCount(entry));
      for (const mark of await marks.all()) {
        await expect(mark).toBeVisible();
      }
      const body = (await page.getByRole('main').innerText()).replace(
        /\s+/g,
        ' ',
      );
      for (const fact of forbidden) {
        expect(body, fact).not.toContain(fact);
      }
      expect(body).not.toMatch(
        new RegExp(`\\b${String(workshop.capacity)}\\b`),
      );
    });

    test('does not scroll sideways', async ({ page }) => {
      await page.goto(`/${entry.id}`);
      const overflow = await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
    });

    test('carries the five security headers', async ({ request }) => {
      const headers = (await request.get(`/${entry.id}`)).headers();
      for (const [name, value] of Object.entries(HEADERS)) {
        expect(headers[name], name).toBe(value);
      }
    });
  });
}

test.describe('with JavaScript off', () => {
  test.use({ javaScriptEnabled: false });

  for (const entry of pages) {
    test(`/${entry.id} shows all its text`, async ({ page }) => {
      await page.goto(`/${entry.id}`);
      const body = (await page.getByRole('main').innerText()).replace(
        /\s+/g,
        ' ',
      );
      for (const words of wordsOf(entry)) {
        expect(body).toContain(words);
      }
      await expect(
        page.getByText('OWNER TO CONFIRM', { exact: true }),
      ).toHaveCount(placeholderCount(entry));
    });
  }
});

test('the refund page and the FAQ carry the contact links from the site file', async ({
  page,
}) => {
  const site = JSON.parse(readFileSync('src/content/site.json', 'utf8')) as {
    contact: {
      email?: string;
      hosts: { instagram: string }[];
    };
  };
  for (const slug of ['refund', 'faq']) {
    await page.goto(`/${slug}`);
    const hrefs = await page
      .getByRole('main')
      .getByRole('link')
      .evaluateAll((links) => links.map((a) => a.getAttribute('href')));
    expect(hrefs).toEqual(
      expect.arrayContaining([
        ...(site.contact.email === undefined ? [] : [site.contact.email]),
        ...site.contact.hosts.map((host) => host.instagram),
      ]),
    );
    expect(hrefs.join(' ')).not.toMatch(/whatsapp|wa\.me/i);
  }
});
