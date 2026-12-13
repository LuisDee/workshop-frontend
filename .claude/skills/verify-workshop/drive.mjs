#!/usr/bin/env node
// Drives the built page the way a visitor does, once per profile.
/* global document */
// Usage: node .claude/skills/verify-workshop/drive.mjs --origin http://127.0.0.1:PORT [--target desktop|phones|all] [--out evidence]
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { chromium, devices, webkit } from '@playwright/test';
import {
  ANDROIDS,
  IN_APP_HEIGHT_CUT,
  IPHONES,
  slugOf,
} from '../../../scripts/phones.mjs';

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
);
const ENGINES = { chromium, webkit };
const DESKTOP_VIEWPORT = { width: 1440, height: 900 };
const TARGETS = ['desktop', 'phones', 'all'];

/**
 * @typedef {{ slug: string, group: 'desktop' | 'phones', engine: 'chromium' | 'webkit', options: Record<string, unknown>, width: number }} Profile
 */

/** @param {string} key */
function deviceOf(key) {
  const device = devices[key];
  if (!device) throw new Error(`Playwright has no device named ${key}`);
  return device;
}

/** @param {ReturnType<typeof deviceOf>} device */
function withoutEngine(device) {
  const copy = { ...device };
  Reflect.deleteProperty(copy, 'defaultBrowserType');
  return copy;
}

/** @returns {Profile[]} */
function buildProfiles() {
  /** @type {Profile[]} */
  const profiles = [
    {
      slug: 'desktop-chromium-1440',
      group: 'desktop',
      engine: 'chromium',
      options: { viewport: DESKTOP_VIEWPORT },
      width: DESKTOP_VIEWPORT.width,
    },
  ];
  for (const key of IPHONES) {
    const device = withoutEngine(deviceOf(key));
    profiles.push(
      {
        slug: `phone-${slugOf(key)}`,
        group: 'phones',
        engine: 'webkit',
        options: device,
        width: device.viewport.width,
      },
      {
        slug: `phone-${slugOf(key)}-in-app`,
        group: 'phones',
        engine: 'webkit',
        options: {
          ...device,
          viewport: {
            width: device.viewport.width,
            height: device.viewport.height - IN_APP_HEIGHT_CUT,
          },
        },
        width: device.viewport.width,
      },
    );
  }
  for (const key of ANDROIDS) {
    const device = withoutEngine(deviceOf(key));
    profiles.push({
      slug: `phone-${slugOf(key)}`,
      group: 'phones',
      engine: 'chromium',
      options: device,
      width: device.viewport.width,
    });
  }
  return profiles;
}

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
 * @param {Profile} profile
 * @param {string} origin
 * @param {string} out
 */
async function drive(profile, origin, out) {
  const browser = await ENGINES[profile.engine].launch();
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
    const context = await browser.newContext({
      ...profile.options,
      serviceWorkers: 'block',
    });
    const page = await context.newPage();
    // Playwright injects a stylesheet when it takes a screenshot. WebKit refuses it
    // under the page's CSP and logs an error, so the listener stops before the shot.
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
    row.problems.push(error instanceof Error ? error.message : String(error));
  } finally {
    await browser.close();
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
await writeFile(path.join(out, 'drive.json'), `${JSON.stringify(rows, null, 2)}\n`);
process.exit(rows.every((r) => r.pass) ? 0 : 1);
