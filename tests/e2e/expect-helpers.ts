import type { Page } from '@playwright/test';

export interface StepScan {
  lit: number[];
}

export async function scanSteps(page: Page): Promise<StepScan[]> {
  const { top, bottom, count } = await page.evaluate(() => {
    const list = document.querySelector('[data-testid="expect-steps"]');
    if (list === null) throw new Error('no step list');
    const box = list.getBoundingClientRect();
    return {
      top: box.top + scrollY,
      bottom: box.bottom + scrollY,
      count: list.querySelectorAll('[data-step]').length,
    };
  });
  const scans: StepScan[] = Array.from({ length: count }, () => ({ lit: [] }));
  const from = Math.max(0, top - 700);
  for (let y = from; y <= bottom; y += 12) {
    await page.evaluate((to) => {
      window.scrollTo(0, to);
    }, y);
    await page.evaluate(() => {
      return new Promise((done) => {
        requestAnimationFrame(() => {
          done(null);
        });
      });
    });
    const seen = await page.evaluate(() =>
      [
        ...document.querySelectorAll<HTMLElement>(
          '[data-testid="expect-steps"] [data-step]',
        ),
      ].map((item) => {
        const weight = Number(getComputedStyle(item).getPropertyValue('--w'));
        const title = item.querySelector('.step__t');
        const box = title?.getBoundingClientRect();
        return {
          weight,
          at: box ? (box.top + box.height / 2) / innerHeight : -1,
        };
      }),
    );
    seen.forEach((step, index) => {
      if (step.weight >= 0.99) scans[index]?.lit.push(step.at);
    });
  }
  return scans;
}
