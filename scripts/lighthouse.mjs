import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { METRICS, median, toRun } from './lighthouse-variance.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const BUILT_PAGES = '.cloudflare/output/v1/workers/default/assets';

/**
 * @returns {number | undefined}
 */
export function portOverride() {
  const raw = process.env.LHCI_PORT;
  return raw === undefined || raw === '' ? undefined : Number(raw);
}

export function chromePath() {
  return chromium.executablePath();
}

/**
 * @param {boolean} ci
 * @returns {string}
 */
export function chromeFlags(ci) {
  return ci ? '--headless=new --no-sandbox' : '--headless=new';
}

/**
 * @param {string[]} args
 * @returns {number}
 */
export function lhci(args) {
  const result = spawnSync('npx', ['lhci', ...args], {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, CHROME_PATH: chromePath() },
  });
  return result.status ?? 1;
}

/** @returns {string[]} */
export function collectOverrides() {
  const port = portOverride();
  const flags = `--settings.chromeFlags=${chromeFlags(process.env.CI !== undefined)}`;
  if (port === undefined) return [flags];
  return [
    flags,
    `--url=http://localhost:${String(port)}/`,
    `--startServerCommand=npm run build && npm run preview -- --port ${String(port)} --ignore-lock`,
    `--startServerReadyPattern=localhost:${String(port)}`,
  ];
}

/**
 * Lighthouse has no audit for a video poster, so the gate reads the built HTML.
 * @param {string} html
 * @returns {string[]} the opening tag of every video that has no poster
 */
export function videosWithoutPoster(html) {
  const tags = html.match(/<video\b(?:"[^"]*"|'[^']*'|[^>"'])*>/gi) ?? [];
  return tags.filter((tag) => {
    const attributes = tag
      .slice('<video'.length)
      .matchAll(/([^\s"'=/>]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s>]*))?/g);
    return !Array.from(attributes).some(
      ([, name, value]) =>
        name?.toLowerCase() === 'poster' &&
        (value ?? '').replace(/^["']|["']$/g, '') !== '',
    );
  });
}

/**
 * @param {string} dir
 * @returns {string[]}
 */
function htmlFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return htmlFiles(full);
    return entry.name.endsWith('.html') ? [full] : [];
  });
}

/** @returns {number} */
function checkPosters() {
  let status = 0;
  for (const file of htmlFiles(path.join(root, BUILT_PAGES))) {
    const bad = videosWithoutPoster(readFileSync(file, 'utf8'));
    if (bad.length === 0) continue;
    status = 1;
    console.error(
      `${path.relative(root, file)}: ${String(bad.length)} <video> without a poster attribute: ${bad[0] ?? ''}`,
    );
  }
  return status;
}

/** @type {(text: string) => import('./lighthouse-variance.mjs').Report} */
const parseReport = JSON.parse;

function printMedians() {
  const dir = path.join(root, '.lighthouseci');
  const runs = readdirSync(dir)
    .filter((name) => /^lhr-.*\.json$/.test(name))
    .map((name) =>
      toRun(parseReport(readFileSync(path.join(dir, name), 'utf8'))),
    );
  for (const { metric, label } of METRICS) {
    console.log(
      `median of ${String(runs.length)}  ${label}: ${String(median(runs.map((run) => run[metric])))}`,
    );
  }
}

const entry = process.argv[1];
if (
  entry !== undefined &&
  path.resolve(entry) === fileURLToPath(import.meta.url)
) {
  const collected = lhci(['collect', ...collectOverrides()]);
  if (collected !== 0) process.exit(collected);
  printMedians();
  const posters = checkPosters();
  const asserted = lhci(['assert']);
  process.exit(posters === 0 ? asserted : posters);
}
