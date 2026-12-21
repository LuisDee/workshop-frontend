import { describe, expect, it } from 'vitest';
import { fillCheckout } from '../../scripts/lib/checkout-driver.mjs';
import type { Page } from 'playwright';
import { thirdOutcome } from '../../src/capacity/proof';

interface Options {
  readonly chooser: boolean;
  readonly terms: boolean;
}

/** Records what a buyer does on a fake checkout page, in order. */
function fakePage({ chooser, terms }: Options) {
  const log: string[] = [];
  const locator = (selector: string) => ({
    count: () =>
      Promise.resolve(
        selector === 'select[name=billingCountry]'
          ? chooser
            ? 1
            : 0
          : selector === '#individualName' ||
              selector === 'input[name=billingPostalCode]'
            ? 1
            : 0,
      ),
    waitFor: () =>
      selector === 'select[name=billingCountry]' && !chooser
        ? Promise.reject(new Error('absent'))
        : Promise.resolve(),
    fill: (value: string) => {
      log.push(`fill ${selector}=${value}`);
      return Promise.resolve();
    },
    click: () => {
      log.push('pay');
      return Promise.resolve();
    },
  });
  const page = {
    log,
    locator,
    waitForSelector: () => Promise.resolve(),
    waitForTimeout: () => Promise.resolve(),
    selectOption: (_: string, value: string) => {
      log.push(`country ${value}`);
      return Promise.resolve();
    },
    fill: (selector: string, value: string) => {
      log.push(`fill ${selector}=${value}`);
      return Promise.resolve();
    },
    getByText: (pattern: RegExp) => ({
      first: () => ({
        waitFor: () =>
          pattern.test('$12.34')
            ? Promise.resolve()
            : Promise.reject(new Error('no such text')),
        click: () => {
          log.push('dollars');
          return Promise.resolve();
        },
      }),
    }),
    getByRole: (role: string, { name }: { name: RegExp }) => {
      const present =
        terms &&
        role === 'checkbox' &&
        name.test('I agree to the Terms of Service');
      const box = {
        first: () => box,
        waitFor: () =>
          present ? Promise.resolve() : Promise.reject(new Error('absent')),
        check: () => {
          log.push('terms');
          return Promise.resolve();
        },
      };
      return box;
    },
  };
  return page;
}

describe('fillCheckout on the current checkout', () => {
  it('chooses dollars, fills buyer and card, ticks terms, then pays last', async () => {
    const page = fakePage({ chooser: true, terms: true });
    await fillCheckout(page as unknown as Page, 'success', 'buyer@example.com');
    const log = page.log;
    expect(log[log.length - 1]).toBe('pay');
    const at = (part: string) => log.findIndex((l) => l.includes(part));
    expect(at('dollars')).toBeGreaterThanOrEqual(0);
    expect(at('country US')).toBeGreaterThanOrEqual(0);
    expect(log).toContain('fill input[name=email]=buyer@example.com');
    expect(log).toContain('fill input[name=cardNumber]=4242424242424242');
    expect(log).toContain('fill input[name=billingName]=Test Buyer');
    expect(at('terms')).toBeGreaterThanOrEqual(0);
    expect(at('dollars')).toBeLessThan(at('country US'));
    expect(at('country US')).toBeLessThan(at('input[name=email]'));
    expect(at('terms')).toBeLessThan(log.length - 1);
    expect(at('input[name=cardCvc]')).toBeLessThan(at('terms'));
  });

  it('still reaches pay on a page with no chooser and no terms box', async () => {
    const page = fakePage({ chooser: false, terms: false });
    await fillCheckout(page as unknown as Page, 'success', 'buyer@example.com');
    expect(page.log[page.log.length - 1]).toBe('pay');
    expect(page.log).not.toContain('terms');
    expect(page.log).not.toContain('dollars');
    expect(page.log).toContain('fill input[name=cardNumber]=4242424242424242');
  });
});

describe('what the third buyer met', () => {
  const base = {
    cardInputPresent: true,
    thanksReached: false,
    refusalSeen: false,
    termsSeen: false,
  };

  it('reads the terms message as an unfinished form, not a refusal', () => {
    expect(thirdOutcome({ ...base, termsSeen: true })).toBe('inconclusive');
    expect(thirdOutcome({ ...base, refusalSeen: true, termsSeen: true })).toBe(
      'inconclusive',
    );
  });

  it('tells the four outcomes apart', () => {
    expect(thirdOutcome({ ...base, cardInputPresent: false })).toBe(
      'not-offered',
    );
    expect(thirdOutcome({ ...base, refusalSeen: true })).toBe(
      'refused-at-submit',
    );
    expect(thirdOutcome({ ...base, thanksReached: true })).toBe('bought');
    expect(thirdOutcome(base)).toBe('inconclusive');
  });
});
