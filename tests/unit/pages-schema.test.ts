import { describe, expect, it } from 'vitest';
import {
  findPlaceholders,
  pageSchema,
  type Page,
} from '../../src/lib/pages-schema';

const good = {
  slug: 'sample',
  title: 'Sample',
  description: 'A sample page.',
  order: 1,
  sections: [
    {
      heading: 'One',
      blocks: [
        { kind: 'text', text: 'Plain words.' },
        { kind: 'placeholder', text: 'A promise.' },
        { kind: 'contact' },
        { kind: 'link', text: 'Refunds', href: '/refund' },
      ],
    },
  ],
};

function parse(value: unknown): Page {
  return pageSchema.parse(value);
}

describe('page schema', () => {
  it('accepts a page with every block kind', () => {
    expect(parse(good).sections[0]?.blocks).toHaveLength(4);
  });

  it.each([
    ['an unknown block kind', { kind: 'html', text: 'x' }],
    ['a text block with no text', { kind: 'text' }],
    ['a blank text block', { kind: 'text', text: '  ' }],
    ['a placeholder with no text', { kind: 'placeholder' }],
    ['a contact block with extra keys', { kind: 'contact', text: 'x' }],
    [
      'a link with an external address',
      { kind: 'link', text: 'x', href: 'https://example.com' },
    ],
    ['a link with no href', { kind: 'link', text: 'x' }],
  ])('rejects %s', (_name, block) => {
    const bad = { ...good, sections: [{ heading: 'One', blocks: [block] }] };
    expect(pageSchema.safeParse(bad).success).toBe(false);
  });

  it.each([
    ['an extra key on the page', { ...good, extra: 1 }],
    [
      'an extra key on a section',
      { ...good, sections: [{ ...good.sections[0], extra: 1 }] },
    ],
    ['no sections', { ...good, sections: [] }],
    ['a bad slug', { ...good, slug: 'Not A Slug' }],
    ['a negative order', { ...good, order: -1 }],
    ['a fractional order', { ...good, order: 1.5 }],
    ['no description', { ...good, description: '' }],
  ])('rejects %s', (_name, bad) => {
    expect(pageSchema.safeParse(bad).success).toBe(false);
  });
});

describe('slug and link address', () => {
  const messageFor = (value: unknown) =>
    pageSchema
      .safeParse(value)
      .error?.issues.map((issue) => issue.message)
      .join('|');
  const withSlug = (slug: string) => ({ ...good, slug });
  const withHref = (href: string) => ({
    ...good,
    sections: [{ heading: 'One', blocks: [{ kind: 'link', text: 'x', href }] }],
  });

  it.each(['a', 'refund', 'a-bc', 'a1-b2-c3'])(
    'accepts the slug %s',
    (slug) => {
      expect(pageSchema.safeParse(withSlug(slug)).success).toBe(true);
    },
  );

  it.each(['a-', '-a', 'a--b', 'A', 'a b', 'a_b', 'a/b', ''])(
    'rejects the slug "%s" and says to use kebab-case',
    (slug) => {
      expect(messageFor(withSlug(slug))).toBe('use kebab-case');
    },
  );

  it.each(['/', '/refund', '/a-b', '/a1'])('accepts the link %s', (href) => {
    expect(pageSchema.safeParse(withHref(href)).success).toBe(true);
  });

  it.each(['refund', 'x/refund', '/a/b', '/a b', '/Refund', '/a?x=1', '//x'])(
    'rejects the link "%s" and says to use an internal path',
    (href) => {
      expect(messageFor(withHref(href))).toBe('use an internal path');
    },
  );
});

describe('findPlaceholders', () => {
  it('finds none in a page with no placeholder block', () => {
    const page = parse({
      ...good,
      sections: [{ heading: 'A', blocks: [{ kind: 'contact' }] }],
    });
    expect(findPlaceholders([{ name: 'a.json', page }])).toEqual([]);
    expect(findPlaceholders([])).toEqual([]);
  });

  it('names the file and heading of every placeholder', () => {
    const one = parse(good);
    const two = parse({
      ...good,
      sections: [
        {
          heading: 'B',
          blocks: [
            { kind: 'placeholder', text: 'x' },
            { kind: 'placeholder', text: 'y' },
          ],
        },
        { heading: 'C', blocks: [{ kind: 'text', text: 'z' }] },
      ],
    });
    expect(
      findPlaceholders([
        { name: 'one.json', page: one },
        { name: 'two.json', page: two },
      ]),
    ).toEqual([
      { name: 'one.json', heading: 'One' },
      { name: 'two.json', heading: 'B' },
      { name: 'two.json', heading: 'B' },
    ]);
  });
});
