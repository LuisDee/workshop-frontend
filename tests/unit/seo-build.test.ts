import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { Temporal } from 'temporal-polyfill';
import { POLICY_LINKS } from '../../src/lib/policy-links';
import {
  buildCopy,
  editJson,
  removeCopy,
  type SiteCopy,
} from './support/build-copy';

const root = path.resolve(import.meta.dirname, '../..');
const workshopFile = path.join(
  root,
  'src/content/workshops/beginner-heels-workshop.json',
);
const siteFile = path.join(root, 'src/content/site.json');

interface Local {
  at: string;
  zone: string;
}
interface WorkshopFile {
  title: string;
  hosts: string[];
  start: Local;
  end: Local;
  venue: { name: string; address: string; country: string };
  price: number;
  currency: string;
  earlyBird: { price: number; deadline: Local };
  intro: {
    heading: string;
    lead: string;
    highlights: { title: string; description: string }[];
    closing: string;
  };
}

const content = JSON.parse(readFileSync(workshopFile, 'utf8')) as WorkshopFile;
const site = JSON.parse(readFileSync(siteFile, 'utf8')) as {
  url: string;
  name: string;
};

const epochOf = ({ at, zone }: Local) =>
  Temporal.PlainDateTime.from(at).toZonedDateTime(zone).epochMilliseconds /
  1000;
const epochOfIso = (iso: string) =>
  Temporal.Instant.from(iso).epochMilliseconds / 1000;
const major = (minorUnits: number) => (minorUnits / 100).toFixed(2);

interface Ld {
  name: string;
  startDate: string;
  endDate: string;
  location: { name: string; address: string };
  organizer: { name: string }[];
  image: string[];
  offers: {
    price: string;
    priceCurrency: string;
    url: string;
    validThrough?: string;
  };
}

function jsonLd(html: string): Ld {
  const blocks = [
    ...html.matchAll(/<script type="application\/ld\+json">([^<]*)<\/script>/g),
  ];
  expect(blocks).toHaveLength(1);
  return JSON.parse(blocks[0]?.[1] ?? '') as Ld;
}

function tag(html: string, key: string) {
  const pattern = new RegExp(
    `<meta (?:name|property)="${key}" content="([^"]*)"`,
  );
  return pattern.exec(html)?.[1];
}

const deadline = epochOf(content.earlyBird.deadline);

let before: SiteCopy;
let after: SiteCopy;
let changed: SiteCopy;
const copies: SiteCopy[] = [];

beforeAll(() => {
  before = buildCopy({ env: { SOURCE_DATE_EPOCH: String(deadline - 1) } });
  after = buildCopy({ env: { SOURCE_DATE_EPOCH: String(deadline + 1) } });
  changed = buildCopy({
    env: { SOURCE_DATE_EPOCH: String(deadline - 1) },
    edit: (dir) => {
      editJson(path.join(dir, 'src/content/site.json'), (value) => {
        value.url = 'https://elsewhere.example';
      });
      editJson(
        path.join(dir, 'src/content/workshops/beginner-heels-workshop.json'),
        (value) => {
          const early = value.earlyBird as { price: number };
          early.price += 1000;
          value.price = (value.price as number) + 1000;
        },
      );
    },
  });
  copies.push(before, after, changed);
}, 600_000);

afterAll(() => {
  copies.forEach(removeCopy);
});

const decoded = (markup: string) =>
  markup
    .replace(/<[^>]*>/g, '')
    .replace(/&#(\d+);/g, (_, code: string) =>
      String.fromCodePoint(Number(code)),
    )
    .replace(/&amp;/g, '&')
    .trim();

describe('the built page shows the intro from the content file', () => {
  test('the visible heading, lead, highlights and closing line are the content', () => {
    const html = before.read('index.html');
    const section = /<section id="workshop"[^>]*>([\s\S]*?)<\/section>/.exec(
      html,
    )?.[1];
    const heading = /<h2[^>]*>([\s\S]*?)<\/h2>/.exec(section ?? '')?.[1];
    expect(decoded(heading ?? '')).toBe(content.intro.heading);
    const texts = (tag: string) =>
      [
        ...(section ?? '').matchAll(
          new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'g'),
        ),
      ].map((match) => decoded(match[1] ?? '').trim());
    const { lead, highlights, closing } = content.intro;
    expect(texts('h3')).toEqual(highlights.map((point) => point.title));
    expect(texts('p')).toEqual([
      lead,
      ...highlights.map((point) => point.description),
      closing,
    ]);
  });

  test('the heading is not hidden from view', () => {
    const html = before.read('index.html');
    expect(html).toMatch(/<h2 id="workshop-h"(?![^>]*class="sr")/);
  });
});

describe('the built page carries the content file in its structured data', () => {
  test('name, dates, place and hosts are the content', () => {
    const ld = jsonLd(before.read('index.html'));
    expect(ld.name).toBe(content.title);
    expect(epochOfIso(ld.startDate)).toBe(epochOf(content.start));
    expect(epochOfIso(ld.endDate)).toBe(epochOf(content.end));
    expect(ld.location).toMatchObject({
      name: content.venue.name,
      address: `${content.venue.address}, ${content.venue.country}`,
    });
    expect(ld.organizer.map((person) => person.name)).toEqual(content.hosts);
  });

  test('built before the deadline, the offer is the early price and ends at the deadline', () => {
    const { offers } = jsonLd(before.read('index.html'));
    expect(offers.price).toBe(major(content.earlyBird.price));
    expect(offers.priceCurrency).toBe(content.currency);
    expect(epochOfIso(offers.validThrough ?? '')).toBe(deadline);
    expect(offers.url).toBe(`${site.url}/`);
  });

  test('built after the deadline, the offer is the standard price with no end', () => {
    const { offers } = jsonLd(after.read('index.html'));
    expect(offers.price).toBe(major(content.price));
    expect(offers.priceCurrency).toBe(content.currency);
    expect(offers.validThrough).toBeUndefined();
  });

  test('the early price is in no offer of the page built after the deadline', () => {
    const html = after.read('index.html');
    const { offers } = jsonLd(html);
    expect(JSON.stringify(offers)).not.toContain(
      major(content.earlyBird.price),
    );
    expect(tag(html, 'description')).not.toContain(
      major(content.earlyBird.price),
    );
  });

  test('changing the content files changes the output', () => {
    const { offers, image } = jsonLd(changed.read('index.html'));
    expect(offers.price).toBe(major(content.earlyBird.price + 1000));
    expect(offers.url).toBe('https://elsewhere.example/');
    expect(image).toEqual(['https://elsewhere.example/og.png']);
  });
});

describe('the built page head', () => {
  test('canonical, og and twitter tags are absolute and use the site url', () => {
    const html = before.read('index.html');
    expect(html).toContain(`<link rel="canonical" href="${site.url}/"`);
    expect(tag(html, 'og:url')).toBe(`${site.url}/`);
    expect(tag(html, 'og:image')).toBe(`${site.url}/og.png`);
    expect(tag(html, 'twitter:image')).toBe(`${site.url}/og.png`);
    expect(tag(html, 'twitter:card')).toBe('summary_large_image');
    expect(tag(html, 'og:title')).toBe(`${content.title} | ${site.name}`);
    expect(tag(html, 'description')).toContain(content.venue.name);
  });

  test('the description and og description show the early price before and the standard price after', () => {
    const early = (
      tag(before.read('index.html'), 'og:description') ?? ''
    ).replace(/&#x?[0-9a-f]+;/gi, '');
    expect(early).toContain(major(content.earlyBird.price));
    const late = tag(after.read('index.html'), 'og:description') ?? '';
    expect(late).toContain(major(content.price));
    expect(late).not.toContain(major(content.earlyBird.price));
  });
});

describe('the name, the address and the venue on the built pages', () => {
  const ADDRESS = '135 N Victory Blvd, Burbank, CA 91502';
  const title = (html: string) =>
    /<title>([^<]*)<\/title>/.exec(html)?.[1] ?? '';

  test('the home tab reads the workshop title, a bar and the site name', () => {
    expect(title(before.read('index.html'))).toBe(
      'Beginner Heels Workshop | Steph x Deja',
    );
  });

  test('every other page puts its own title first and the site name last', () => {
    expect(title(before.read('404.html'))).toBe(
      'Page not found | Steph x Deja',
    );
    expect(title(before.read('cancelled/index.html'))).toBe(
      'You left checkout | Steph x Deja',
    );
    expect(title(before.read('thanks/index.html'))).toBe(
      'Thank you, Beginner Heels Workshop | Steph x Deja',
    );
  });

  test('link previews carry the site name, the full title and the real address', () => {
    const html = before.read('index.html');
    expect(tag(html, 'og:site_name')).toBe('Steph x Deja');
    expect(tag(html, 'og:title')).toBe(
      'Beginner Heels Workshop | Steph x Deja',
    );
    expect(tag(html, 'twitter:title')).toBe(
      'Beginner Heels Workshop | Steph x Deja',
    );
    expect(html).toContain(
      '<link rel="canonical" href="https://stephxdeja.com/"',
    );
    expect(before.read('robots.txt')).toContain(
      'Sitemap: https://stephxdeja.com/sitemap-index.xml',
    );
  });

  test('the street address is on the page, on the thanks page and in the structured data with the country', () => {
    expect(before.read('index.html')).toContain(`Mihran K Studios, ${ADDRESS}`);
    expect(before.read('thanks/index.html')).toContain(
      `Mihran K Studios, ${ADDRESS}`,
    );
    expect(jsonLd(before.read('index.html')).location.address).toBe(
      `${ADDRESS}, United States`,
    );
  });

  test('the thanks page gives the short zone name, not the zone id', () => {
    const html = before.read('thanks/index.html');
    expect(html).toContain('PST');
    expect(html).not.toContain('America/Los_Angeles');
  });

  test('no email address and no mailto link on any public page', () => {
    const leaks = [
      'index.html',
      '404.html',
      'thanks/index.html',
      'cancelled/index.html',
      ...POLICY_LINKS.map((link) => `${link.id}/index.html`),
    ].filter((file) => {
      const html = before.read(file);
      return html.includes('mailto:') || /[\w.+-]+@[\w-]+\.[\w.-]+/.test(html);
    });
    expect(leaks).toEqual([]);
  });
});

describe('the share image', () => {
  test('is a 1200 by 630 PNG served from the og:image path', () => {
    const png = readFileSync(path.join(before.assets, 'og.png'));
    expect([...png.subarray(0, 8)]).toEqual([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
    expect(png.readUInt32BE(16)).toBe(1200);
    expect(png.readUInt32BE(20)).toBe(630);
    expect(
      new URL(tag(before.read('index.html'), 'og:image') ?? '').pathname,
    ).toBe('/og.png');
  });
});

describe('sitemap and robots', () => {
  test('the sitemap lists the home page and only pages on the production host', () => {
    const index = before.read('sitemap-index.xml');
    expect(
      [...index.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]),
    ).toEqual([`${site.url}/sitemap-0.xml`]);
    const urls = [
      ...before.read('sitemap-0.xml').matchAll(/<loc>([^<]*)<\/loc>/g),
    ].map((m) => m[1]);
    expect(urls).toContain(`${site.url}/`);
    for (const url of urls) {
      expect(String(url).startsWith(`${site.url}/`)).toBe(true);
    }
  });

  test('robots.txt allows crawling and names the sitemap on the production host', () => {
    const lines = before.read('robots.txt').split('\n');
    expect(lines).toContain('User-agent: *');
    expect(lines).toContain('Allow: /');
    expect(lines).toContain(`Sitemap: ${site.url}/sitemap-index.xml`);
  });

  test('another site url moves the sitemap and robots with it', () => {
    expect(changed.read('robots.txt')).toContain(
      'Sitemap: https://elsewhere.example/sitemap-index.xml',
    );
    expect(changed.read('sitemap-0.xml')).toContain(
      '<loc>https://elsewhere.example/</loc>',
    );
    expect(changed.read('sitemap-0.xml')).not.toContain(site.url);
  });

  test('preview hosts are still told noindex and the production host is not matched', () => {
    const headers = readFileSync(path.join(root, 'public/_headers'), 'utf8');
    const blocks = headers.split(/\n(?=\S)/);
    const preview = blocks.find((block) => block.includes('workers.dev'));
    expect(preview).toContain('X-Robots-Tag: noindex, nofollow');
    expect(headers).not.toContain(new URL(site.url).hostname);
  });
});
