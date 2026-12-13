import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Browser, BrowserContext, Page } from '@playwright/test';
import { holdRequests } from '../../scripts/lib/slow-route.mjs';
import { sheet } from '../../scripts/filmstrip.mjs';

const POSITIONS = [0, 0.25, 0.5, 0.75, 1];

const evidenceDir = process.env.DRILL_EVIDENCE_DIR;

export interface Drill {
  name: string;
  only?: 'chromium' | 'webkit';
  arrange(page: Page, context: BrowserContext): Promise<void>;
  restore?(context: BrowserContext): Promise<void>;
}

export const holdEveryRequest = holdRequests;

export async function undo(drill: Drill, context: BrowserContext) {
  await drill.restore?.(context);
}

export function lastSectionShows(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const last = [...document.querySelectorAll('section')].at(-1);
    if (last === undefined) return false;
    const box = last.getBoundingClientRect();
    return box.bottom > 0 && box.top < window.innerHeight;
  });
}

export async function blankSectionsInView(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const skip = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE']);
    const hidden = (el: Element) => {
      for (let up: Element | null = el; up; up = up.parentElement) {
        const style = getComputedStyle(up);
        if (style.opacity === '0' || style.visibility === 'hidden') return true;
      }
      return false;
    };
    return [...document.querySelectorAll('section')]
      .filter((section) => {
        const box = section.getBoundingClientRect();
        return box.bottom > 0 && box.top < window.innerHeight;
      })
      .filter((section) => {
        const holders = [section, ...section.querySelectorAll('*')].filter(
          (el) =>
            !skip.has(el.tagName) &&
            [...el.childNodes].some(
              (node) =>
                node.nodeType === Node.TEXT_NODE &&
                (node.textContent ?? '').trim() !== '',
            ),
        );
        return holders.length > 0 && holders.every(hidden);
      })
      .map(
        (section) => section.getAttribute('aria-label') ?? section.className,
      );
  });
}

export async function emptySections(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll('section, [data-scene]')]
      .filter((el) => el.getBoundingClientRect().height <= 0)
      .map((el) => el.id || el.tagName.toLowerCase()),
  );
}

export async function scrollTo(page: Page, progress: number) {
  await page.evaluate((p) => {
    const room = document.documentElement.scrollHeight - window.innerHeight;
    window.scrollTo(0, Math.max(room, 0) * p);
  }, progress);
}

export async function saveFilmstrip(
  browser: Browser,
  page: Page,
  name: string,
) {
  if (evidenceDir === undefined) return;
  const dir = path.resolve(evidenceDir);
  const tiles: { progress: number; png: Buffer }[] = [];
  for (const progress of POSITIONS) {
    await scrollTo(page, progress);
    await page.evaluate(
      () =>
        new Promise((resolve) => {
          requestAnimationFrame(() => {
            requestAnimationFrame(resolve);
          });
        }),
    );
    tiles.push({
      progress,
      png: await page.screenshot({ scale: 'css', animations: 'disabled' }),
    });
  }
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, `${name}.png`), await sheet(browser, tiles));
  await scrollTo(page, 0);
}
