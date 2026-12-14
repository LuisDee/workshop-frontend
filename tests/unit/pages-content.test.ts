import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { POLICY_LINKS } from '../../src/lib/policy-links';
import { OWNER_MARKER, pageSchema } from '../../src/lib/pages-schema';

const dir = 'src/content/pages';
const files = readdirSync(dir).filter((f) => f.endsWith('.json'));
const real = files.map((f) => ({
  name: f,
  raw: readFileSync(`${dir}/${f}`, 'utf8'),
}));

function parse(value: unknown) {
  return pageSchema.parse(value);
}

describe('the real page files', () => {
  it('are the four pages the buyer needs', () => {
    expect(files.sort()).toEqual([
      'faq.json',
      'privacy.json',
      'refund.json',
      'terms.json',
    ]);
  });

  it.each(real)(
    '$name parses and its slug matches its file name',
    ({ name, raw }) => {
      const page = parse(JSON.parse(raw));
      expect(`${page.slug}.json`).toBe(name);
    },
  );

  it('are exactly the pages the footer lists, each at /<id>/', () => {
    const pages = real.map(({ raw }) => parse(JSON.parse(raw)));
    expect(pages.map((p) => p.slug).sort()).toEqual(
      POLICY_LINKS.map((l) => l.id).sort(),
    );
    for (const link of POLICY_LINKS) {
      expect(link.href).toBe(`/${link.id}/`);
    }
  });

  it.each(real)('$name never contains the owner marker itself', ({ raw }) => {
    expect(raw).not.toContain(OWNER_MARKER);
  });

  it('the refund page holds exactly the one case: more payments than places', () => {
    const refund = parse(
      JSON.parse(readFileSync(`${dir}/refund.json`, 'utf8')),
    );
    const blocks = refund.sections.flatMap((s) => s.blocks);
    const promises = blocks.filter((b) => b.kind === 'placeholder');
    expect(promises).toHaveLength(1);
    const [promise] = promises;
    expect(promise?.text).toMatch(
      /more payments are received than there are places/i,
    );
    expect(promise?.text).toMatch(/latest payments/i);
    expect(promise?.text).toMatch(/in full/i);
    expect(blocks.filter((b) => b.kind === 'contact')).toHaveLength(1);
    expect(blocks.filter((b) => b.kind === 'text')).toHaveLength(0);
  });
});
