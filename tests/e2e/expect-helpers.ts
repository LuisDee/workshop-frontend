import type { Locator, Page } from '@playwright/test';

export function stepTitled(page: Page, title: string): Locator {
  return page.getByTestId('expect-step').filter({
    has: page.getByTestId('expect-title').getByText(title, { exact: true }),
  });
}

export interface StepScan {
  lit: number[];
}

const LIT_LINE = 0.4;

export async function litLines(page: Page): Promise<number[]> {
  const list = page.getByTestId('expect-steps');
  let text = await list.getAttribute('data-lit-at');
  for (let still = 0; still < 3;) {
    await page.waitForTimeout(150);
    const next = await list.getAttribute('data-lit-at');
    still = next === text ? still + 1 : 0;
    text = next;
  }
  if (text === null) throw new Error('the step list has no lit lines');
  return text.split(' ').map(Number);
}

export async function progressOfStep(
  page: Page,
  index: number,
): Promise<number> {
  const at = await litLines(page);
  const first = at[0] ?? 0;
  const last = at[at.length - 1] ?? first;
  return ((at[index] ?? first) - first) / (last - first);
}

export async function scanSteps(page: Page): Promise<StepScan[]> {
  const at = await litLines(page);
  const { top, count, height } = await page.evaluate(() => {
    const list = document.querySelector('[data-testid="expect-steps"]');
    if (list === null) throw new Error('no step list');
    const box = list.getBoundingClientRect();
    return {
      top: box.top + scrollY,
      height: innerHeight,
      count: list.querySelectorAll('[data-step]').length,
    };
  });
  const bottom = top + (at[at.length - 1] ?? 0) - LIT_LINE * height;
  const scans: StepScan[] = Array.from({ length: count }, () => ({ lit: [] }));
  const from = Math.max(0, top - 700);
  for (let y = from; y <= bottom; y += 6) {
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
