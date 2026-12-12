import { spawnSync } from 'node:child_process';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * The port is pinned in lighthouserc.json. LHCI_PORT moves it, so two runs on
 * one machine do not collide.
 *
 * @returns {number | undefined}
 */
export function portOverride() {
  const raw = process.env.LHCI_PORT;
  return raw === undefined || raw === '' ? undefined : Number(raw);
}

/** Chrome comes from Playwright, so CI installs one browser, not two. */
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
    `--startServerReadyPattern=Local\\s+http://localhost:${String(port)}`,
  ];
}

const entry = process.argv[1];
if (
  entry !== undefined &&
  path.resolve(entry) === fileURLToPath(import.meta.url)
) {
  const collected = lhci(['collect', ...collectOverrides()]);
  process.exit(collected === 0 ? lhci(['assert']) : collected);
}
