import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { POLICY_LINKS } from '../../src/lib/policy-links';
import { test, expect } from './fixtures';

const BUILT = '.cloudflare/output/v1/workers/default/assets';
const MISSING = '/no-such-page';
const INDEXABLE = new Set(['/', ...POLICY_LINKS.map((link) => link.href)]);

const site = JSON.parse(readFileSync('src/content/site.json', 'utf8')) as {
  name: string;
  url: string;
  themeColor: string;
  contact: { email?: string };
};

interface Built {
  file: string;
  canonicalPath: string;
  visit: string;
  status: number;
}

function htmlFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return htmlFiles(full);
    return entry.name.endsWith('.html') ? [full] : [];
  });
}

function builtPages(): Built[] {
  const files = htmlFiles(BUILT);
  if (files.length === 0) throw new Error(`no built pages under ${BUILT}`);
  return files.sort().map((full) => {
    const relative = path.relative(BUILT, full).split(path.sep).join('/');
    const route = relative.replace(/(^|\/)index\.html$/, '$1');
    const canonicalPath =
      route === relative
        ? `/${relative.slice(0, -'.html'.length)}/`
        : `/${route}`;
    const notFound = relative === '404.html';
    return {
      file: relative,
      canonicalPath,
      visit: notFound ? MISSING : canonicalPath,
      status: notFound ? 404 : 200,
    };
  });
}

const pages = builtPages();

test('the built output has the home page and the not-found page', () => {
  expect(pages.map((page) => page.file)).toEqual(
    expect.arrayContaining(['index.html', '404.html']),
  );
});

interface Head {
  lang: string | null;
  charset: string | null;
  viewport: string | null;
  title: string;
  description: string | null;
  canonicals: (string | null)[];
  icons: (string | null)[];
  themeColors: (string | null)[];
  robots: (string | null)[];
}

function readHead(): Head {
  const attr = (selector: string, name: string) =>
    [...document.head.querySelectorAll(selector)].map((element) =>
      element.getAttribute(name),
    );
  return {
    lang: document.documentElement.getAttribute('lang'),
    charset: attr('meta[charset]', 'charset')[0] ?? null,
    viewport: attr('meta[name="viewport"]', 'content')[0] ?? null,
    title: document.title,
    description: attr('meta[name="description"]', 'content')[0] ?? null,
    canonicals: attr('link[rel="canonical"]', 'href'),
    icons: attr('link[rel="icon"]', 'href'),
    themeColors: attr('meta[name="theme-color"]', 'content'),
    robots: attr('meta[name="robots"]', 'content'),
  };
}

function firstTabbable(): string | null {
  const selector =
    'a[href], button, input, select, textarea, summary, [tabindex]:not([tabindex="-1"])';
  const first = document.querySelector(selector);
  return first?.getAttribute('href') ?? null;
}

for (const built of pages) {
  const robots = INDEXABLE.has(built.canonicalPath) ? [] : ['noindex'];

  test.describe(built.file, () => {
    test('has the head a browser and a search engine read', async ({
      page,
    }) => {
      const origins = new Set<string>();
      page.on('request', (request) => {
        origins.add(new URL(request.url()).origin);
      });
      const response = await page.goto(built.visit);
      expect(response?.status()).toBe(built.status);
      const origin = new URL(page.url()).origin;

      const head = await page.evaluate(readHead);
      expect(head.lang).toBe('en');
      expect(head.charset?.toLowerCase()).toBe('utf-8');
      expect(head.viewport).toMatch(/width=device-width.*initial-scale=1/);
      expect(head.title.trim()).not.toBe('');
      expect((head.description ?? '').trim()).not.toBe('');
      expect(head.canonicals).toEqual([
        new URL(built.canonicalPath, site.url).href,
      ]);
      expect(head.themeColors).toEqual([site.themeColor]);
      expect(head.robots).toEqual(robots);
      expect(head.icons).toHaveLength(1);
      const iconResponse = await page.request.get(head.icons[0] ?? '');
      expect(iconResponse.status()).toBe(200);

      expect([...origins].filter((seen) => seen !== origin)).toEqual([]);
    });

    test('has the landmarks, the heading and the footer links', async ({
      page,
    }) => {
      await page.goto(built.visit);
      await expect(page.getByRole('banner'), 'no top bar').toHaveCount(0);
      await expect(page.getByRole('main')).toHaveCount(1);
      await expect(page.getByRole('contentinfo')).toHaveCount(1);
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);

      const footer = page.getByRole('contentinfo');
      await expect(footer.getByRole('link')).toHaveText(
        POLICY_LINKS.map((link) => link.label),
      );
      for (const link of POLICY_LINKS) {
        await expect(
          footer.getByRole('link', { name: link.label }),
        ).toHaveAttribute('href', link.href);
      }
      await expect(
        footer.getByRole('link', { name: 'Contact us' }),
        'no contact button in the footer',
      ).toHaveCount(0);
    });

    test('links back to the home page unless it is the home page', async ({
      page,
    }) => {
      test.skip(built.canonicalPath === '/', 'this is the home page');
      await page.goto(built.visit);
      await expect(
        page
          .getByRole('main')
          .getByRole('link', { name: /workshop|home|ticket/i }),
      ).toHaveAttribute('href', '/');
    });

    test('has a skip link that is first in the page and moves focus into main', async ({
      page,
    }) => {
      await page.goto(built.visit);
      expect(await page.evaluate(firstTabbable)).toBe('#main');
      const skip = page.getByRole('link', { name: /skip to main/i });
      await skip.focus();
      await expect(skip).toBeInViewport();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('main')).toBeFocused();
    });

    test('puts the skip link under the first Tab press', async ({
      page,
      isMobile,
    }) => {
      test.skip(isMobile, 'a phone browser has no Tab key order to test');
      await page.goto(built.visit);
      await page.keyboard.press('Tab');
      await expect(
        page.getByRole('link', { name: /skip to main/i }),
      ).toBeFocused();
    });

    test('has no accessibility violations', async ({ page }) => {
      await page.goto(built.visit);
      const results = await new AxeBuilder({ page }).analyze();
      expect(results.violations).toEqual([]);
    });

    test.describe('with JavaScript off', () => {
      test.use({ javaScriptEnabled: false });

      test('keeps the landmarks, the heading and the skip link', async ({
        page,
      }) => {
        await page.goto(built.visit);
        await expect(page.getByRole('banner')).toHaveCount(0);
        await expect(page.getByRole('main')).toHaveCount(1);
        await expect(page.getByRole('contentinfo')).toHaveCount(1);
        await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
        await expect(
          page.getByRole('contentinfo').getByRole('link'),
        ).toHaveCount(POLICY_LINKS.length);
        const skip = page.getByRole('link', { name: /skip to main/i });
        await skip.focus();
        await page.keyboard.press('Enter');
        await expect(page.getByRole('main')).toBeFocused();
      });
    });
  });
}
