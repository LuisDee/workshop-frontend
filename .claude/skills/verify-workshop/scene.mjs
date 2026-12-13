#!/usr/bin/env node
/* global window, getComputedStyle */
// Checks the frozen scroll scene on one phone and on desktop.
// Usage: node .claude/skills/verify-workshop/scene.mjs --origin http://127.0.0.1:PORT
// Prints one PASS/FAIL line per check. Exit 0 only if all pass.
import process from 'node:process';
import { chromium, devices, webkit } from '@playwright/test';

const flag = process.argv.indexOf('--origin');
const given = process.argv[flag + 1];
if (flag === -1 || given === undefined) {
  console.error('usage: scene.mjs --origin http://127.0.0.1:PORT');
  process.exit(2);
}
const origin = new URL(given).origin;
const phone = { ...devices['iPhone 17'] };
Reflect.deleteProperty(phone, 'defaultBrowserType');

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

/** @param {import('@playwright/test').Page} page */
const barTransform = (page) =>
  page
    .getByTestId('sample-bar')
    .evaluate((el) => getComputedStyle(el).transform);

for (const [engine, label, options] of /** @type {const} */ ([
  [chromium, 'desktop', { viewport: { width: 1440, height: 900 } }],
  [webkit, 'iphone-17', phone],
])) {
  const browser = await engine.launch();
  const context = await browser.newContext(options);
  const page = await context.newPage();
  await page.goto(`${origin}/?freeze=sample:0.5`);
  await page.waitForFunction(
    () => /** @type {unknown} */ (window.__motion) !== undefined,
  );
  const motion = /** @type {{ scenes: string[]; frozen: string | null } | undefined} */ (
    await page.evaluate(() => /** @type {unknown} */ (window.__motion))
  );
  record(
    `${label} __motion`,
    motion?.frozen === 'sample' && motion.scenes.includes('sample'),
    JSON.stringify(motion),
  );
  const held = await barTransform(page);
  record(`${label} frozen at 0.5`, held.startsWith('matrix(0.5, 0, 0, 1,'), held);
  await page.close();

  const reduced = await browser.newContext({
    ...options,
    reducedMotion: 'reduce',
  });
  const quiet = await reduced.newPage();
  await quiet.goto(`${origin}/`);
  await quiet.evaluate(() => {
    window.scrollBy(0, 600);
  });
  const card = quiet.getByTestId('sample-card');
  const cardCss = await card.evaluate((el) => {
    const css = getComputedStyle(el);
    return `opacity=${css.opacity} transform=${css.transform}`;
  });
  record(
    `${label} reduced motion`,
    (await card.isVisible()) && cardCss === 'opacity=1 transform=none',
    cardCss,
  );

  const bare = await browser.newContext({ ...options, javaScriptEnabled: false });
  const plain = await bare.newPage();
  await plain.goto(`${origin}/`);
  record(
    `${label} javascript off`,
    (await plain.getByRole('heading', { name: 'Scroll scene' }).isVisible()) &&
      (await plain.getByTestId('buy-link').isVisible()),
    'heading and buy link visible',
  );
  await browser.close();
}
process.exit(checks.every(Boolean) ? 0 : 1);
