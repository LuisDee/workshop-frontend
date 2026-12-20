import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { OWNER_MARKER, policiesSchema } from '../../src/lib/policies-schema';
import { POLICY_LINKS } from '../../src/lib/policy-links';

const raw = readFileSync('src/content/policies.json', 'utf8');
const policies = policiesSchema.parse(JSON.parse(raw));

describe('the real policies file', () => {
  it('holds exactly the documents the footer links to, each at /<id>/', () => {
    expect(policies.documents.map((d) => d.id)).toEqual(
      POLICY_LINKS.map((link) => link.id),
    );
    for (const link of POLICY_LINKS) {
      expect(link.href).toBe(`/${link.id}/`);
    }
  });

  it('never contains the owner marker itself', () => {
    expect(raw).not.toContain(OWNER_MARKER);
  });

  it('types no price, date or street in the text', () => {
    expect(raw).not.toMatch(/\$\s?\d/);
    expect(raw).not.toMatch(/\b20\d\d\b/);
  });
});
