import { describe, expect, it } from 'vitest';
import { tickWaiverIfRequired } from '../../scripts/lib/sandbox-run/steps.mjs';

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
