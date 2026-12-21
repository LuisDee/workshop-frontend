import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { linkNotOffered } from '../../scripts/lib/checkout-drive.mjs';

function fakePage(items: string[], expressLabel: string | null) {
  const frames =
    expressLabel === null
      ? []
      : [
          {
            url: () => 'https://js.stripe.com/express-checkout',
            locator: () => ({
              first: () => ({
                getAttribute: () => Promise.resolve(expressLabel),
              }),
            }),
          },
        ];
  return {
    frames: () => frames,
    waitForTimeout: (ms: number) => {
      vi.advanceTimersByTime(ms);
      return Promise.resolve();
    },
    locator: () => ({
      evaluateAll: () => Promise.resolve(items),
    }),
  } as unknown as Parameters<typeof linkNotOffered>[0];
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('the Link check shared by the sandbox run and the buy matrix', () => {
  it('passes when the card item loaded and Link is nowhere', async () => {
    const out = await linkNotOffered(fakePage(['card', 'cashapp'], null));
    expect(out).toEqual({ saw: 'Link not shown', error: null });
  });

  it('fails on an express Link button', async () => {
    const out = await linkNotOffered(fakePage(['card'], 'Pay with Link'));
    expect(out.error).toMatch(/express button "Pay with Link"/);
  });

  it('fails on a link_instant_debit accordion item', async () => {
    const out = await linkNotOffered(
      fakePage(['card', 'link_instant_debit'], null),
    );
    expect(out.error).toMatch(/link_instant_debit accordion item/);
  });

  it('refuses to pass when the card item never loaded', async () => {
    const out = await linkNotOffered(fakePage([], null));
    expect(out.error).toMatch(/no card option/);
  });
});
