import { describe, expect, it } from 'vitest';
import {
  draftDocuments,
  policiesSchema,
  type Policies,
} from '../../src/lib/policies-schema';
import { POLICY_LINKS } from '../../src/lib/policy-links';

const document = (id: string) => ({
  id,
  title: id,
  description: `About ${id}.`,
  layout: 'terms',
  lead: 'Lead.',
  approved: true,
  entries: [{ heading: 'One', text: 'Words.' }],
});
const good = { documents: POLICY_LINKS.map((link) => document(link.id)) };

function parse(value: unknown): Policies {
  return policiesSchema.parse(value);
}

describe('policies schema', () => {
  it('accepts the four documents in footer order', () => {
    expect(parse(good).documents.map((d) => d.id)).toEqual(
      POLICY_LINKS.map((link) => link.id),
    );
  });

  it('names the order it wants when a document is missing', () => {
    const result = policiesSchema.safeParse({
      documents: good.documents.slice(1),
    });
    expect(result.error?.issues).toEqual([
      expect.objectContaining({
        code: 'custom',
        message: 'documents must be refund, privacy, terms, faq in that order',
        path: ['documents'],
      }),
    ]);
  });

  it.each([
    ['a missing document', { documents: good.documents.slice(1) }],
    [
      'documents in another order',
      { documents: [...good.documents].reverse() },
    ],
    [
      'an unknown id',
      {
        documents: [
          { ...good.documents[0], id: 'cookies' },
          ...good.documents.slice(1),
        ],
      },
    ],
    ['an extra key', { ...good, extra: 1 }],
    [
      'an unknown layout',
      {
        documents: [
          { ...good.documents[0], layout: 'grid' },
          ...good.documents.slice(1),
        ],
      },
    ],
    [
      'no entries',
      {
        documents: [
          { ...good.documents[0], entries: [] },
          ...good.documents.slice(1),
        ],
      },
    ],
    [
      'a blank entry',
      {
        documents: [
          { ...good.documents[0], entries: [{ heading: ' ', text: 'x' }] },
          ...good.documents.slice(1),
        ],
      },
    ],
    [
      'no approved flag',
      {
        documents: [
          { ...good.documents[0], approved: undefined },
          ...good.documents.slice(1),
        ],
      },
    ],
  ])('rejects %s', (_name, bad) => {
    expect(policiesSchema.safeParse(bad).success).toBe(false);
  });
});

describe('draftDocuments', () => {
  it('lists the documents the owner has not approved', () => {
    const mixed = parse({
      documents: good.documents.map((d, index) => ({
        ...d,
        approved: index % 2 === 0,
      })),
    });
    expect(draftDocuments(mixed).map((d) => d.id)).toEqual(['privacy', 'faq']);
  });

  it('lists none when every document is approved', () => {
    expect(draftDocuments(parse(good))).toEqual([]);
  });
});
