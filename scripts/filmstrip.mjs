import { spawn, spawnSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { chromium, devices } from '@playwright/test';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PROGRESS = [0, 0.25, 0.5, 0.75, 1];
const SIZES = [
  { ...devices['iPhone 17'].viewport },
  { width: 1440, height: 900 },
  { width: 1280, height: 640 },
];
const COLUMNS = PROGRESS.length;
const TILE_WIDTH = 300;

/** @returns {Promise<number>} */
function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(() => {
        resolve(typeof address === 'object' && address ? address.port : 0);
      });
    });
  });
}

/** @param {string} url */
async function waitFor(url) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const response = await fetch(url).catch(() => undefined);
    if (response?.ok) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`preview did not start at ${url}`);
}

async function startPreview() {
  const port = await freePort();
  const child = spawn(
    'npx',
    [
      'astro',
      'preview',
      '--port',
      String(port),
      '--host',
      '127.0.0.1',
      '--ignore-lock',
    ],
    { cwd: root, stdio: 'ignore' },
  );
  const origin = `http://127.0.0.1:${String(port)}`;
  try {
    await waitFor(origin);
  } catch (error) {
    child.kill();
    throw error;
  }
  return {
    origin,
    stop: () => {
      child.kill();
    },
  };
}

/**
 * @param {import('@playwright/test').Browser} browser
 * @param {string} origin
 * @returns {Promise<string[]>}
 */
async function sceneNames(browser, origin) {
  const page = await browser.newPage();
  await page.goto(origin);
  await page.waitForFunction(() => window.__motion !== undefined);
  /** @type {unknown} */
  const names = await page.evaluate(() => window.__motion?.scenes ?? []);
  await page.close();
  const list = Array.isArray(names) ? /** @type {unknown[]} */ (names) : [];
  const valid = list.filter(
    (name) => typeof name === 'string' && name.trim() !== '',
  );
  if (
    valid.length === 0 ||
    valid.length !== list.length ||
    new Set(valid).size !== valid.length
  ) {
    throw new Error(`page reported bad scene names: ${JSON.stringify(names)}`);
  }
  return /** @type {string[]} */ (valid);
}

/**
 * @param {import('@playwright/test').BrowserContext} context
 * @param {string} origin
 * @param {string} name
 * @param {number} progress
 * @returns {Promise<Buffer>}
 */
async function photograph(context, origin, name, progress) {
  const page = await context.newPage();
  await page.goto(`${origin}/?freeze=${name}:${String(progress)}`);
  await page.waitForFunction(() => window.__motion?.frozen !== undefined);
  await page.waitForSelector('[data-testid="availability"][data-read]', {
    state: 'attached',
  });
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(
    ({ trackSelector, p }) => {
      const track = document.querySelector(trackSelector);
      if (track === null) throw new Error('scene track not found');
      const rect = track.getBoundingClientRect();
      const room = Math.max(rect.height - window.innerHeight, 0);
      window.scrollTo(0, window.scrollY + rect.top + room * p);
    },
    { trackSelector: `[data-scene="${name}"]`, p: progress },
  );
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => {
    const copied = [
      'position',
      'top',
      'left',
      'right',
      'bottom',
      'width',
      'height',
      'transform',
      'object-fit',
      'object-position',
      'z-index',
      'opacity',
      'border-radius',
      'filter',
    ];
    document.querySelector('.grain')?.remove();
    const decoded = [];
    const videos = /** @type {NodeListOf<HTMLVideoElement>} */ (
      document.querySelectorAll('video[poster]')
    );
    for (const video of videos) {
      const box = getComputedStyle(video);
      if (box.display === 'none') continue;
      const image = new Image();
      image.alt = '';
      image.src = video.poster;
      for (const property of copied) {
        image.style.setProperty(property, box.getPropertyValue(property));
      }
      video.before(image);
      video.style.visibility = 'hidden';
      decoded.push(image.decode());
    }
    return Promise.all(decoded);
  });
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(resolve);
        });
      }),
  );
  await page.mouse.move(0, 0);
  const png = await page.screenshot({
    scale: 'css',
    animations: 'disabled',
    caret: 'hide',
  });
  await page.close();
  return png;
}

/**
 * @param {import('@playwright/test').Browser} browser
 * @param {{ progress: number, png: Buffer }[]} tiles
 * @returns {Promise<Buffer>}
 */
export async function sheet(browser, tiles) {
  const scaled = await Promise.all(
    tiles.map(async ({ progress, png }) => ({
      progress,
      png: await sharp(png).resize({ width: TILE_WIDTH }).png().toBuffer(),
    })),
  );
  const cells = scaled
    .map(
      ({ progress, png }) =>
        `<figure><img src="data:image/png;base64,${png.toString('base64')}"><figcaption>${String(progress)}</figcaption></figure>`,
    )
    .join('');
  const html = `<!doctype html><meta charset="utf-8"><style>
    body{margin:0;padding:12px;background:#fff;font:12px monospace;width:${String(COLUMNS * (TILE_WIDTH + 12))}px}
    main{display:grid;grid-template-columns:repeat(${String(COLUMNS)},${String(TILE_WIDTH)}px);gap:12px}
    figure{margin:0}img{display:block;width:${String(TILE_WIDTH)}px;border:1px solid #888}
  </style><main>${cells}</main>`;
  const context = await browser.newContext({
    viewport: { width: COLUMNS * (TILE_WIDTH + 12) + 24, height: 400 },
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();
  await page.setContent(html);
  await page.evaluate(() => document.fonts.ready);
  const png = await page.screenshot({
    fullPage: true,
    scale: 'css',
    animations: 'disabled',
    caret: 'hide',
  });
  await context.close();
  return png;
}

/**
 * Writes one contact sheet per scene and width. Without `origin` it builds the
 * site and serves it itself. With `origin` it photographs the running site.
 * @param {{ outDir?: string, origin?: string }} [options]
 * @returns {Promise<string[]>} the files written
 */
export async function filmstrip(options = {}) {
  const outDir = options.outDir ?? path.join(root, 'evidence', 'filmstrips');
  if (options.origin === undefined) {
    const built = spawnSync('npm', ['run', 'build'], {
      cwd: root,
      stdio: 'ignore',
    });
    if (built.status !== 0) throw new Error('build failed');
  }
  await mkdir(outDir, { recursive: true });
  const preview =
    options.origin === undefined
      ? await startPreview()
      : { origin: options.origin, stop: () => undefined };
  const browser = await chromium.launch();
  /** @type {string[]} */
  const written = [];
  try {
    const names = await sceneNames(browser, preview.origin);
    for (const name of names) {
      for (const size of SIZES) {
        const context = await browser.newContext({
          viewport: size,
          deviceScaleFactor: 1,
        });
        /** @type {{ progress: number, png: Buffer }[]} */
        const tiles = [];
        for (const progress of PROGRESS) {
          tiles.push({
            progress,
            png: await photograph(context, preview.origin, name, progress),
          });
        }
        await context.close();
        const file = path.join(outDir, `${name}-${String(size.width)}.png`);
        await writeFile(file, await sheet(browser, tiles));
        written.push(file);
      }
    }
  } finally {
    await browser.close();
    preview.stop();
  }
  return written;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const files = await filmstrip();
  console.log(files.join('\n'));
}
