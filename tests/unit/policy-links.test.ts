import { describe, expect, it } from 'vitest';
import { POLICY_LINKS } from '../../src/lib/policy-links';

describe('policy links', () => {
  it('offers refund, privacy, terms and faq in that order', () => {
    expect(POLICY_LINKS.map((link) => link.id)).toEqual([
      'refund',
      'privacy',
      'terms',
      'faq',
    ]);
  });

  it('gives each one a label and a root-relative path ending in a slash', () => {
    for (const link of POLICY_LINKS) {
      expect(link.label.length).toBeGreaterThan(0);
      expect(link.href).toBe(`/${link.id}/`);
    }
  });

  it('has no repeated label', () => {
    const labels = POLICY_LINKS.map((link) => link.label);
    expect(new Set(labels).size).toBe(labels.length);
  });
});
