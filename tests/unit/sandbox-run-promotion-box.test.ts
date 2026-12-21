import { describe, expect, it } from 'vitest';
import { promotionBox } from '../../scripts/lib/checkout-drive.mjs';

describe('promotionBox', () => {
  it('returns the visible promotion input, not a hidden first match', async () => {
    const hidden = { name: 'hidden', isVisible: () => Promise.resolve(false) };
    const shown = { name: 'shown', isVisible: () => Promise.resolve(true) };
    const all = {
      first: () => hidden,
      filter: () => ({ first: () => shown }),
    };
    const none = { isVisible: () => Promise.resolve(false) };
    const control = { filter: () => ({ first: () => none }) };
    const page = { locator: () => all, getByText: () => control };
    const box = await promotionBox(page as never);
    expect(box).toBe(shown);
  });
});
