import { readdirSync } from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import type { JSHandle, Page } from '@playwright/test';
import sharp from 'sharp';
import { coverOf } from './fixtures';

const BUILT = '.cloudflare/output/v1/workers/default/assets';
const MISSING = '/no-such-page';
const TAB_CAP = 200;
const FRAME_STEP = 0.25;
const FRAME_CAP = 240;
const PAGE_FRAMES = 9;
const SAMPLE_PIXELS = 6000;
const FOCUS_PAD = 8;
const MEDIA_PRESSES = 12;
const WORST_PERCENTILE = 0.95;

export interface BuiltPage {
  file: string;
  visit: string;
  status: number;
}

export interface Stop {
  name: string;
  testid: string | null;
}

export interface TextOverVideo {
  text: string;
  video: number;
  selector: string;
  ratio: number;
  needed: number;
  time: number;
  frames: number;
}

function htmlFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return htmlFiles(full);
    return entry.name.endsWith('.html') ? [full] : [];
  });
}

export function builtPages(): BuiltPage[] {
  const files = htmlFiles(BUILT);
  if (files.length === 0) throw new Error(`no built pages under ${BUILT}`);
  return files.sort().map((full) => {
    const file = path.relative(BUILT, full).split(path.sep).join('/');
    if (file === '404.html') return { file, visit: MISSING, status: 404 };
    return {
      file,
      visit: `/${file.replace(/(^|\/)index\.html$/, '$1')}`,
      status: 200,
    };
  });
}

function overlapsVideo(selector: string): boolean {
  const element = document.querySelector(selector);
  if (element === null) return false;
  const box = element.getBoundingClientRect();
  return [...document.querySelectorAll('video')].some((video) => {
    const clip = video.getBoundingClientRect();
    return (
      box.left < clip.right &&
      box.right > clip.left &&
      box.top < clip.bottom &&
      box.bottom > clip.top
    );
  });
}

function reasonOf(node: { any: { data?: unknown }[] }): string {
  const data = node.any[0]?.data;
  if (typeof data === 'object' && data !== null && 'messageKey' in data) {
    return String(data.messageKey);
  }
  return 'no reason given';
}

export async function scan(
  page: Page,
  undecided = new Map<string, string>(),
): Promise<string[]> {
  const results = await new AxeBuilder({ page })
    .options({ rules: { 'target-size': { enabled: true } } })
    .analyze();
  const problems = results.violations.map(
    (violation) =>
      `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).join(' | ')}`,
  );
  const incomplete = results.incomplete
    .filter((item) => item.id === 'color-contrast')
    .flatMap((item) => item.nodes);
  for (const node of incomplete) {
    const [selector, ...rest] = node.target;
    const measured =
      typeof selector === 'string' &&
      rest.length === 0 &&
      (await page.evaluate(overlapsVideo, selector));
    if (!measured) {
      const message = `color-contrast could not be decided and no video sample covers it: ${node.target.join(' ')} (${reasonOf(node)})`;
      if (typeof selector === 'string' && rest.length === 0) {
        undecided.set(selector, message);
      } else {
        problems.push(message);
      }
    }
  }
  return problems;
}

export const lowContrast = (measured: TextOverVideo[]) =>
  measured.filter((item) => item.ratio < item.needed);

export async function pageProblems(page: Page): Promise<string[]> {
  const undecided = new Map<string, string>();
  const problems = await scan(page, undecided);
  const unmeasured: string[] = [];
  const measured = await worstFrameContrast(
    page,
    PAGE_FRAMES,
    (message) => {
      unmeasured.push(message);
    },
    [...undecided.keys()],
  );
  problems.push(...unmeasured);
  for (const item of lowContrast(measured)) {
    problems.push(
      `text over ${item.video < 0 ? 'backdrop' : 'video'} "${item.text}" is ${item.ratio.toFixed(2)}:1, needs ${String(item.needed)}:1, at ${item.time.toFixed(2)}s`,
    );
  }
  const measuredTexts = new Set(measured.map((item) => item.selector));
  for (const [selector, message] of undecided) {
    if (!measuredTexts.has(selector)) problems.push(message);
  }
  return problems;
}

function focusFacts(element: Element | null, pad: number) {
  if (element === null || element === document.body) return null;
  const box = element.getBoundingClientRect();
  const id = element.id === '' ? '' : `#${element.id}`;
  return {
    name: `<${element.tagName.toLowerCase()}${id}> "${element.textContent.trim().slice(0, 30)}"`,
    testid: element.getAttribute('data-testid'),
    controlledMedia:
      (element instanceof HTMLVideoElement ||
        element instanceof HTMLAudioElement) &&
      element.hasAttribute('controls'),
    box: {
      x: Math.max(0, box.left - pad),
      y: Math.max(0, box.top - pad),
      width:
        Math.min(window.innerWidth, box.right + pad) -
        Math.max(0, box.left - pad),
      height:
        Math.min(window.innerHeight, box.bottom + pad) -
        Math.max(0, box.top - pad),
    },
    inViewport:
      box.width > 0 &&
      box.height > 0 &&
      box.top >= 0 &&
      box.left >= 0 &&
      box.bottom <= window.innerHeight &&
      box.right <= window.innerWidth,
  };
}

async function wasSeen(seen: JSHandle[], current: JSHandle) {
  for (const earlier of seen) {
    if (await earlier.evaluate((a, b) => a === b, current)) return true;
  }
  return false;
}

async function settleScroll(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        let last = Number.NaN;
        let still = 0;
        const check = () => {
          still = window.scrollY === last ? still + 1 : 0;
          last = window.scrollY;
          if (still >= 8) resolve();
          else requestAnimationFrame(check);
        };
        requestAnimationFrame(check);
      }),
  );
}

export async function walkTabs(page: Page): Promise<Stop[]> {
  await page.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur();
  });
  const nextKey =
    page.context().browser()?.browserType().name() === 'webkit' &&
    process.platform === 'darwin'
      ? 'Alt+Tab'
      : 'Tab';
  const stops: Stop[] = [];
  const problems: string[] = [];
  let previous = '';
  let mediaPresses = 0;
  const seen: JSHandle[] = [];
  for (let step = 0; step < TAB_CAP; step += 1) {
    await page.keyboard.press(nextKey);
    await settleScroll(page);
    const active = await page.evaluateHandle(() => document.activeElement);
    const facts = await active.evaluate(focusFacts, FOCUS_PAD);
    if (facts === null) return report(stops, problems);
    const revisit = await wasSeen(seen, active);
    seen.push(active);
    // Tab walks through a native media element's own controls while
    // activeElement stays on the element, so those presses are one stop.
    if (
      revisit &&
      facts.controlledMedia &&
      facts.name === previous &&
      mediaPresses < MEDIA_PRESSES
    ) {
      mediaPresses += 1;
      continue;
    }
    previous = facts.name;
    mediaPresses = 0;
    if (revisit) {
      if (stops[0]?.name === facts.name && stops.length > 1) {
        return report(stops, problems);
      }
      problems.push(
        `focus came back to ${facts.name}; the last stops were ${stops
          .slice(-5)
          .map((stop) => stop.name)
          .join(', ')}`,
      );
      return report(stops, problems);
    }
    stops.push({ name: facts.name, testid: facts.testid });
    if (!facts.inViewport)
      problems.push(`${facts.name} is not in the viewport`);
    const cover = await active.evaluate(coverOf);
    if (cover !== undefined)
      problems.push(`${facts.name} is covered by ${cover}`);
    const focused = await page.screenshot({ clip: facts.box });
    await active.evaluate((element) => {
      (element as HTMLElement).blur();
    });
    const blurred = await page.screenshot({ clip: facts.box });
    await active.evaluate((element) => {
      (element as HTMLElement).focus();
    });
    if (focused.equals(blurred)) {
      problems.push(`${facts.name} shows no focus mark`);
    }
  }
  problems.push(
    `focus did not leave the page in ${String(TAB_CAP)} presses; the last stops were ${stops
      .slice(-5)
      .map((stop) => stop.name)
      .join(', ')}`,
  );
  return report(stops, problems);
}

function report(stops: Stop[], problems: string[]): Stop[] {
  if (problems.length > 0) {
    throw new Error(`keyboard walk failed:\n${problems.join('\n')}`);
  }
  return stops;
}

interface Probe {
  index: number;
  text: string;
  rgb: [number, number, number];
  large: boolean;
  box: { x: number; y: number; width: number; height: number };
  video: number;
  selector: string;
}

function probeTexts(extra: string[]): Probe[] {
  const videos = [...document.querySelectorAll('video')];
  const found: Probe[] = [];
  let index = 0;
  for (const element of document.body.querySelectorAll('*')) {
    const own = [...element.childNodes]
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent ?? '')
      .join('')
      .trim();
    if (own === '') continue;
    const box = element.getBoundingClientRect();
    const video = videos.findIndex((clip) => {
      const clipBox = clip.getBoundingClientRect();
      return (
        box.width > 0 &&
        box.left < clipBox.right &&
        box.right > clipBox.left &&
        box.top < clipBox.bottom &&
        box.bottom > clipBox.top
      );
    });
    const selector = extra.find((candidate) => element.matches(candidate));
    if (video < 0 && selector === undefined) continue;
    const style = getComputedStyle(element);
    const scale = style.color.startsWith('color(') ? 255 : 1;
    const [red = 0, green = 0, blue = 0] = (style.color.match(/[\d.]+/g) ?? [])
      .slice(0, 3)
      .map((channel) => Number(channel) * scale);
    const size = parseFloat(style.fontSize);
    const bold = Number(style.fontWeight) >= 700;
    element.setAttribute('data-a11y-probe', String(index));
    found.push({
      index,
      text: own.slice(0, 40),
      rgb: [red, green, blue],
      large: size >= 24 || (bold && size >= 18.66),
      box: {
        x: Math.max(0, box.left) + window.scrollX,
        y: Math.max(0, box.top) + window.scrollY,
        width: box.width,
        height: box.height,
      },
      video,
      selector: selector ?? '',
    });
    index += 1;
  }
  return found;
}

function luminance(red: number, green: number, blue: number): number {
  const lin = (channel: number) => {
    const value = channel / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(red) + 0.7152 * lin(green) + 0.0722 * lin(blue);
}

function ratioOf(first: number, second: number): number {
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

const LOAD_WAIT_MS = 5000;

type ClipState = 'ready' | 'poster' | 'dead';

async function clipState(page: Page, video: number): Promise<ClipState> {
  return page.evaluate(
    async ({ index, wait }) => {
      const clip = document.querySelectorAll('video')[index];
      if (!clip) return 'dead';
      if (getComputedStyle(clip).visibility === 'hidden') return 'poster';
      if (clip.readyState >= 2) return 'ready';
      if (clip.dataset.a11yDead === 'yes') return 'dead';
      clip.preload = 'auto';
      clip.load();
      await new Promise((resolve) => {
        const done = () => {
          resolve(undefined);
        };
        clip.addEventListener('loadeddata', done, { once: true });
        clip.addEventListener('error', done, { once: true });
        AbortSignal.timeout(wait).addEventListener('abort', done);
      });
      if (clip.readyState < 2) clip.dataset.a11yDead = 'yes';
      return clip.readyState >= 2 ? 'ready' : 'dead';
    },
    { index: video, wait: LOAD_WAIT_MS },
  );
}

async function seekTo(page: Page, video: number, time: number) {
  await page.evaluate(
    async ({ index, at }) => {
      const clip = document.querySelectorAll('video')[index];
      if (!clip) return;
      clip.pause();
      await new Promise((resolve) => {
        clip.addEventListener('seeked', resolve, { once: true });
        clip.currentTime = at;
      });
      await new Promise((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(resolve);
        });
      });
    },
    { index: video, at: time },
  );
}

async function durationOf(page: Page, video: number): Promise<number> {
  return page.evaluate(
    (index) => document.querySelectorAll('video')[index]?.duration ?? 0,
    video,
  );
}

export function frameTimes(duration: number, cap = FRAME_CAP): number[] {
  if (!Number.isFinite(duration) || duration <= 0) return [0];
  const count = Math.min(cap, Math.ceil(duration / FRAME_STEP) + 1);
  return Array.from({ length: count }, (_, step) =>
    Math.max(0, Math.min(duration - 0.05, (duration * step) / (count - 1))),
  );
}

async function visibleBox(page: Page, index: number) {
  return page.evaluate((probe) => {
    const element = document.querySelector(
      `[data-a11y-probe="${String(probe)}"]`,
    );
    if (element === null) return null;
    element.scrollIntoView({
      block: 'center',
      inline: 'nearest',
      behavior: 'instant',
    });
    const lines = [...element.childNodes]
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => {
        const range = document.createRange();
        range.selectNodeContents(node);
        return range.getBoundingClientRect();
      })
      .filter((rect) => rect.width > 0 && rect.height > 0);
    const left = Math.min(...lines.map((rect) => rect.left));
    const top = Math.min(...lines.map((rect) => rect.top));
    const right = Math.max(...lines.map((rect) => rect.right));
    const bottom = Math.max(...lines.map((rect) => rect.bottom));
    const x = Math.max(0, left);
    const y = Math.max(0, top);
    const width = Math.min(window.innerWidth, right) - x;
    const height = Math.min(window.innerHeight, bottom) - y;
    return lines.length > 0 && width > 0 && height > 0
      ? { x, y, width, height }
      : null;
  }, index);
}

function refuseUnmeasured(message: string): void {
  throw new Error(message);
}

export async function worstFrameContrast(
  page: Page,
  cap = FRAME_CAP,
  onUnmeasured: (message: string) => void = refuseUnmeasured,
  extra: string[] = [],
): Promise<TextOverVideo[]> {
  const probes = await page.evaluate(probeTexts, extra);
  if (probes.length === 0) return [];
  await page.evaluate(() => {
    const hide = new CSSStyleSheet();
    hide.replaceSync(
      '* { color: transparent !important; text-shadow: none !important; }',
    );
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, hide];
    (window as unknown as { __a11yHide: CSSStyleSheet }).__a11yHide = hide;
  });
  const worst = new Map<number, TextOverVideo>();
  try {
    const videos = [...new Set(probes.map((probe) => probe.video))];
    for (const video of videos) {
      const onVideo = probes.filter((item) => item.video === video);
      const state = video < 0 ? 'poster' : await clipState(page, video);
      if (state === 'dead') {
        for (const probe of onVideo) {
          onUnmeasured(
            `text over video "${probe.text}" was not measured, the clip never loaded`,
          );
        }
        continue;
      }
      const duration = state === 'ready' ? await durationOf(page, video) : 0;
      const times = frameTimes(duration, cap);
      for (const time of times) {
        if (state === 'ready') await seekTo(page, video, time);
        for (const probe of onVideo) {
          const clip = await visibleBox(page, probe.index);
          if (clip === null) {
            if (time === times[0]) {
              onUnmeasured(
                `text over video "${probe.text}" was not measured, it has no visible box`,
              );
            }
            continue;
          }
          const { data, info } = await sharp(await page.screenshot({ clip }))
            .removeAlpha()
            .raw()
            .toBuffer({ resolveWithObject: true });
          const text = luminance(...probe.rgb);
          const ratios: number[] = [];
          const stride = Math.max(
            1,
            Math.floor((info.width * info.height) / SAMPLE_PIXELS),
          );
          for (let at = 0; at < info.width * info.height; at += stride) {
            ratios.push(
              ratioOf(
                text,
                luminance(
                  data[at * 3] ?? 0,
                  data[at * 3 + 1] ?? 0,
                  data[at * 3 + 2] ?? 0,
                ),
              ),
            );
          }
          ratios.sort((a, b) => a - b);
          const ratio =
            ratios[Math.floor(ratios.length * (1 - WORST_PERCENTILE))] ?? 0;
          const before = worst.get(probe.index);
          if (before === undefined || ratio < before.ratio) {
            worst.set(probe.index, {
              text: probe.text,
              video: probe.video,
              selector: probe.selector,
              ratio,
              needed: probe.large ? 3 : 4.5,
              time,
              frames: times.length,
            });
          }
        }
      }
    }
  } finally {
    await page.evaluate(() => {
      const hide = (window as unknown as { __a11yHide?: CSSStyleSheet })
        .__a11yHide;
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
        (sheet) => sheet !== hide,
      );
    });
    await page.evaluate(() => {
      document.querySelectorAll('[data-a11y-probe]').forEach((node) => {
        node.removeAttribute('data-a11y-probe');
      });
    });
  }
  return [...worst.values()];
}
