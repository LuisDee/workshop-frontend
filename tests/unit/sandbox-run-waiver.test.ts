import { describe, expect, it } from 'vitest';
import {
  tickWaiverIfRequired,
  waiverRefusal,
} from '../../scripts/lib/sandbox-run/steps.mjs';

type Page = Parameters<typeof tickWaiverIfRequired>[0];

function tickPage() {
  const ticked: string[] = [];
  const page = {
    getByRole: (role: string) => ({
      check: () => {
        ticked.push(role);
        return Promise.resolve();
      },
    }),
  } as unknown as Page;
  return { page, ticked };
}

describe('the waiver tick before paying', () => {
  it('ticks the checkbox when the workshop requires a waiver', async () => {
    const { page, ticked } = tickPage();
    await tickWaiverIfRequired(page, { waiverRequired: true });
    expect(ticked).toEqual(['checkbox']);
  });

  it('leaves the checkout alone when no waiver is required', async () => {
    const { page, ticked } = tickPage();
    await tickWaiverIfRequired(page, { waiverRequired: false });
    expect(ticked).toEqual([]);
  });
});

function payPage(opts: {
  accepts: boolean;
  invalid: boolean;
  message: boolean;
}) {
  const waits: number[] = [];
  const page = {
    locator: () => ({ click: () => Promise.resolve() }),
    waitForURL: (_url: string, o: { timeout: number }) => {
      waits.push(o.timeout);
      return opts.accepts
        ? Promise.resolve()
        : Promise.reject(new Error('timeout'));
    },
    getByRole: () => ({
      getAttribute: () => Promise.resolve(opts.invalid ? 'true' : null),
    }),
    getByText: () => ({
      first: () => ({ isVisible: () => Promise.resolve(opts.message) }),
    }),
  } as unknown as Page;
  return { page, waits };
}

describe('the refusal without the waiver tick', () => {
  it('fails when the page accepts the payment, even late', async () => {
    const { page } = payPage({ accepts: true, invalid: true, message: true });
    expect(await waiverRefusal(page, 'https://site.test')).toMatch(
      /accepted payment/,
    );
  });

  it('waits as long as the paid path does before calling it refused', async () => {
    const { page, waits } = payPage({
      accepts: false,
      invalid: false,
      message: true,
    });
    expect(await waiverRefusal(page, 'https://site.test')).toBeNull();
    expect(waits).toEqual([60_000]);
  });

  it('passes on the invalid checkbox alone', async () => {
    const { page } = payPage({ accepts: false, invalid: true, message: false });
    expect(await waiverRefusal(page, 'https://site.test')).toBeNull();
  });

  it('fails when nothing was accepted but Stripe showed no error', async () => {
    const { page } = payPage({
      accepts: false,
      invalid: false,
      message: false,
    });
    expect(await waiverRefusal(page, 'https://site.test')).toMatch(
      /no required-field error/,
    );
  });
});
