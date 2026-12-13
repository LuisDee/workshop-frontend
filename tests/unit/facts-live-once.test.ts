import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { loadWorkshops } from '../../src/lib/workshop-files';
import { formatPrice } from '../../src/lib/price';

const root = path.resolve(import.meta.dirname, '../..');

function sources(dir: string): string[] {
  return readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap(
    (entry) => {
      const relative = path.join(dir, entry.name);
      if (entry.isDirectory()) return sources(relative);
      return /\.(ts|astro|mjs)$/.test(entry.name) ? [relative] : [];
    },
  );
}

const files = [
  ...sources('src/pages'),
  'src/lib/seo.ts',
  'src/lib/share-image.ts',
];

const [workshop] = loadWorkshops(path.join(root, 'src/content/workshops'));
if (!workshop) throw new Error('no workshop file');

const facts = [
  workshop.title,
  workshop.venue.name,
  workshop.venue.address,
  ...workshop.hosts,
  workshop.start.at,
  workshop.end.at,
  workshop.earlyBird?.deadline.at,
  String(workshop.price),
  formatPrice(workshop.price, workshop.currency),
  workshop.earlyBird ? String(workshop.earlyBird.price) : undefined,
  workshop.earlyBird
    ? formatPrice(workshop.earlyBird.price, workshop.currency)
    : undefined,
].filter((fact): fact is string => fact !== undefined);

describe('workshop facts live in the content file only', () => {
  test('the checked files exist', () => {
    expect(files).toContain('src/pages/index.astro');
  });

  test.each(files)('%s types none of them', (file) => {
    const text = readFileSync(path.join(root, file), 'utf8');
    expect(facts.filter((fact) => text.includes(fact))).toEqual([]);
  });
});
