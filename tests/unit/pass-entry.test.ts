import { describe, expect, it } from 'vitest';
import { passEntryFrom } from '../../scripts/lib/pass-entry.mjs';

describe('passEntryFrom', () => {
  it('keeps the default entry when STRIPE_PASS_ENTRY is not set', () => {
    expect(passEntryFrom({})).toBe('stripe/workshop/sandbox-restricted');
  });

  it('treats an empty STRIPE_PASS_ENTRY as not set', () => {
    expect(passEntryFrom({ STRIPE_PASS_ENTRY: '' })).toBe(
      'stripe/workshop/sandbox-restricted',
    );
  });

  it('uses STRIPE_PASS_ENTRY when it is set', () => {
    expect(
      passEntryFrom({ STRIPE_PASS_ENTRY: 'stripe/organiser/sandbox' }),
    ).toBe('stripe/organiser/sandbox');
  });
});
