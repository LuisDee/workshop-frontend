#!/usr/bin/env node
/* global window, getComputedStyle, DOMMatrix */
import process from 'node:process';
import { buildProfiles, ENGINES } from './profiles.mjs';

const flag = process.argv.indexOf('--origin');
const given = process.argv[flag + 1];
if (flag === -1 || given === undefined) {
  console.error('usage: scene.mjs --origin http://127.0.0.1:PORT');
  process.exit(2);
}
const origin = new URL(given).origin;

const checks = [];
/**
 * @param {string} name
 * @param {boolean} ok
 * @param {string} detail
 */
function record(name, ok, detail) {
  checks.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`);
}

/**
 * How far the footage frame sits down, as a share of its own height.
 * @param {import('@playwright/test').Page} page
 */
const reelShift = (page) =>
  page.getByTestId('hero-reel').evaluate((el) => {
    const { m42 } = new DOMMatrix(getComputedStyle(el).transform);
    return m42 / /** @type {HTMLElement} */ (el).offsetHeight;
  });

for (const { engine: engineName, slug: label, options } of buildProfiles()) {
  const engine = ENGINES[engineName];
  const browser = await engine.launch();
  const context = await browser.newContext(options);
  const page = await context.newPage();
  await page.goto(`${origin}/?freeze=hero-parallax:1`);
  await page.waitForFunction(
    () => /** @type {unknown} */ (window.__motion) !== undefined,
  );
  const motion = /** @type {{ scenes: string[]; frozen: string | null } | undefined} */ (
    await page.evaluate(() => /** @type {unknown} */ (window.__motion))
  );
  record(
    `${label} __motion`,
    motion?.frozen === 'hero-parallax' &&
      motion.scenes.includes('hero-parallax'),
    JSON.stringify(motion),
  );
  const held = await reelShift(page);
  record(
    `${label} frozen at 1`,
    Math.abs(held - 0.22) < 0.01,
    `reel is ${held.toFixed(3)} of its height down`,
  );
  await page.close();

  const reduced = await browser.newContext({
    ...options,
    reducedMotion: 'reduce',
  });
  const quiet = await reduced.newPage();
  await quiet.goto(`${origin}/`);
  const reelStill = await reelShift(quiet);
  const scrubbing = await quiet
    .getByTestId('expect-steps')
    .evaluate((el) => el.classList.contains('is-scrub'));
  record(
    `${label} reduced motion`,
    reelStill === 0 && !scrubbing,
    `reel shift=${String(reelStill)} scrub=${String(scrubbing)}`,
  );

  const bare = await browser.newContext({ ...options, javaScriptEnabled: false });
  const plain = await bare.newPage();
  await plain.goto(`${origin}/`);
  record(
    `${label} javascript off`,
    (await plain.getByRole('heading', { name: 'What to expect' }).isVisible()) &&
      (await plain.getByTestId('buy-link').isVisible()),
    'heading and buy link visible',
  );
  await browser.close();
}
process.exit(checks.every(Boolean) ? 0 : 1);
