#!/usr/bin/env node
/* global document */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { buildProfiles, ENGINES, TARGETS } from './profiles.mjs';

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
);
/** @param {string[]} argv */
function parseArgs(argv) {
  let origin = '';
  let target = 'all';
  let out = 'evidence';
  for (let i = 0; i < argv.length; i += 1) {
    const value = argv[i + 1];
    if (argv[i] === '--origin' && value) origin = value;
    else if (argv[i] === '--target' && value) target = value;
    else if (argv[i] === '--out' && value) out = value;
    else throw new Error(`unknown argument ${String(argv[i])}`);
    i += 1;
  }
  if (!origin) throw new Error('--origin http://127.0.0.1:PORT is required');
  if (!TARGETS.includes(target))
    throw new Error(`--target must be one of ${TARGETS.join(', ')}`);
  return { origin: new URL(origin).origin, target, out: path.resolve(root, out) };
}

/**
 * @typedef {import('./profiles.mjs').Profile} Profile
 */

/**
 * @param {Profile} profile
 * @param {string} origin
 * @param {string} out
 */
async function drive(profile, origin, out) {
  /** @type {import('@playwright/test').Browser | undefined} */
  let browser;
  /** @type {string[]} */
  const errors = [];
  /** @type {string[]} */
  const external = [];
  const row = {
    profile: profile.slug,
    engine: profile.engine,
    configuredWidth: profile.width,
    h1: '',
    title: '',
    buyLink: '',
    scrollWidth: 0,
    errors,
    external,
    problems: /** @type {string[]} */ ([]),
    screenshot: `drive-${profile.slug}.png`,
  };
  try {
    browser = await ENGINES[profile.engine].launch();
    const context = await browser.newContext({
      ...profile.options,
      serviceWorkers: 'block',
    });
    const page = await context.newPage();
    let watching = true;
    page.on('console', (m) => {
      if (watching && m.type() === 'error') errors.push(m.text());
    });
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('request', (r) => {
      const url = r.url();
      if (!/^(data|blob|about):/.test(url) && new URL(url).origin !== origin)
        external.push(url);
    });
    await page.goto(`${origin}/`);
    row.h1 = (await page.locator('h1').first().innerText()).trim();
    row.title = (await page.title()).trim();
    const buy = page.getByTestId('buy-link');
    const visible = await buy.isVisible();
    const tag = await buy.evaluate((el) => el.tagName).catch(() => '');
    const href = (await buy.getAttribute('href').catch(() => null)) ?? '';
    row.buyLink = `${tag} href=${href}`;
    row.scrollWidth = await page.evaluate(
      () => document.documentElement.scrollWidth,
    );
    watching = false;
    await page.screenshot({
      path: path.join(out, row.screenshot),
      scale: 'css',
    });
    if (row.h1 === '') row.problems.push('h1 is empty');
    if (row.h1 !== row.title)
      row.problems.push(`h1 "${row.h1}" differs from title "${row.title}"`);
    if (!visible) row.problems.push('buy-link is not visible');
    if (tag !== 'A' || href === '')
      row.problems.push('buy-link is not an <a href>');
    if (row.scrollWidth > profile.width)
      row.problems.push(
        `scrollWidth ${String(row.scrollWidth)} > configured width ${String(profile.width)}`,
      );
    if (errors.length) row.problems.push(`${String(errors.length)} console or page errors`);
    if (external.length)
      row.problems.push(`${String(external.length)} requests outside the origin`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    row.problems.push(
      message.includes("Executable doesn't exist")
        ? `browser missing, run npm run doctor and its fix line`
        : message,
    );
  } finally {
    await browser?.close();
  }
  return { ...row, pass: row.problems.length === 0 };
}

const { origin, target, out } = parseArgs(process.argv.slice(2));
await mkdir(out, { recursive: true });
const profiles = buildProfiles().filter(
  (p) => target === 'all' || p.group === target,
);
const rows = [];
for (const profile of profiles) {
  const row = await drive(profile, origin, out);
  rows.push(row);
  console.log(
    `${row.pass ? 'PASS' : 'FAIL'}  ${row.profile}  h1="${row.h1}" scrollWidth=${String(row.scrollWidth)}/${String(row.configuredWidth)}${row.pass ? '' : `  ${row.problems.join('; ')}`}`,
  );
}
const driveJson = path.join(out, 'drive.json');
/** @type {unknown} */
const earlier = await readFile(driveJson, 'utf8').then(
  (text) => /** @type {unknown} */ (JSON.parse(text)),
  () => [],
);
const ran = new Set(rows.map((r) => r.profile));
/** @type {unknown[]} */
const kept = Array.isArray(earlier)
  ? earlier.filter((r) => !ran.has(String(Reflect.get(Object(r), 'profile'))))
  : [];
await writeFile(
  driveJson,
  `${JSON.stringify([...kept, ...rows], null, 2)}\n`,
);
process.exit(rows.every((r) => r.pass) ? 0 : 1);
