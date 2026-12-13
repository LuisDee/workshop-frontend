import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import process from 'node:process';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium, firefox, webkit } from 'playwright-core';
import { checkFfmpeg } from './video/ffmpeg.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const OFFLINE_ENV = 'OFFLINE';
const DEFAULT_PORT = 4321;
const LIVE_KEY = /\b(sk|rk|pk)_live_/;

/**
 * @typedef {{ ok: boolean; detail: string; fix: string }} CheckResult
 * @typedef {{ name: string; run: () => CheckResult | Promise<CheckResult> }} Check
 * @typedef {{ packages?: Record<string, { version?: string; optional?: boolean }> }} LockFile
 */

/** @param {string} file */
function readText(file) {
  return readFileSync(path.join(root, file), 'utf8').trim();
}

/**
 * @param {string} file
 * @returns {LockFile}
 */
function readLock(file) {
  const parsed = /** @type {unknown} */ (JSON.parse(readText(file)));
  return /** @type {LockFile} */ (parsed);
}

/** @returns {CheckResult} */
function nodeVersion() {
  const want = readText('.nvmrc').replace(/^v/, '');
  const have = process.versions.node;
  return {
    ok: have === want,
    detail: `have ${have}, .nvmrc wants ${want}`,
    fix: `nvm install ${want} && nvm use ${want}`,
  };
}

/**
 * @param {LockFile} lock
 * @param {LockFile} installed
 * @returns {string[]}
 */
export function lockMismatches(lock, installed) {
  /** @type {string[]} */
  const problems = [];
  for (const [key, want] of Object.entries(lock.packages ?? {})) {
    if (key === '' || want.version === undefined) continue;
    const have = installed.packages?.[key];
    if (have === undefined) {
      if (want.optional !== true) problems.push(`${key} missing`);
    } else if (have.version !== want.version) {
      problems.push(`${key} ${String(have.version)} != ${want.version}`);
    }
  }
  return problems;
}

/** @returns {CheckResult} */
function dependencies() {
  const fix = 'npm ci';
  const installedFile = 'node_modules/.package-lock.json';
  if (!existsSync(path.join(root, installedFile))) {
    return { ok: false, detail: 'node_modules is not installed', fix };
  }
  const problems = lockMismatches(
    readLock('package-lock.json'),
    readLock(installedFile),
  );
  return {
    ok: problems.length === 0,
    detail:
      problems.length === 0
        ? 'node_modules matches package-lock.json'
        : `${String(problems.length)} differ, first: ${problems[0] ?? ''}`,
    fix,
  };
}

/** @returns {CheckResult} */
function browsers() {
  const missing = [
    ['chromium', chromium.executablePath()],
    ['webkit', webkit.executablePath()],
    ['firefox', firefox.executablePath()],
  ].filter(([, file]) => !existsSync(file ?? ''));
  return {
    ok: missing.length === 0,
    detail:
      missing.length === 0
        ? 'chromium, webkit and firefox installed'
        : `missing ${missing.map(([name]) => name ?? '').join(', ')}`,
    fix: 'npx playwright install chromium webkit firefox',
  };
}

/**
 * @param {number} port
 * @returns {Promise<number | null>}
 */
function tryListen(port) {
  return new Promise((resolve) => {
    const server = createServer();
    server.once('error', () => {
      resolve(null);
    });
    server.listen(port, '127.0.0.1', () => {
      const address = server.address();
      const bound =
        typeof address === 'object' && address ? address.port : port;
      server.close(() => {
        resolve(bound);
      });
    });
  });
}

/** @returns {Promise<CheckResult>} */
async function port() {
  const wanted = Number(process.env.PORT ?? DEFAULT_PORT);
  if ((await tryListen(wanted)) !== null) {
    return { ok: true, detail: `port ${String(wanted)} is free`, fix: '' };
  }
  const free = await tryListen(0);
  return {
    ok: true,
    detail: `port ${String(wanted)} is busy, use ${String(free)} instead`,
    fix: '',
  };
}

/** @returns {CheckResult} */
function offline() {
  return {
    ok: [undefined, '', 'true'].includes(process.env[OFFLINE_ENV]),
    detail: `${OFFLINE_ENV}=${process.env[OFFLINE_ENV] ?? '(unset, so true)'}`,
    fix: `export ${OFFLINE_ENV}=true`,
  };
}

/** @returns {CheckResult} */
function noLiveKey() {
  const names = Object.entries(process.env)
    .filter(([, value]) => LIVE_KEY.test(value ?? ''))
    .map(([name]) => name);
  return {
    ok: names.length === 0,
    detail:
      names.length === 0
        ? 'no live Stripe key in the environment'
        : `live key in ${names.join(', ')}`,
    fix: `unset ${names.join(' ') || 'the variable'}`,
  };
}

/** @returns {CheckResult} */
function gitleaks() {
  const ok =
    spawnSync('gitleaks', ['version'], { stdio: 'ignore' }).status === 0;
  return {
    ok,
    detail: ok ? 'gitleaks installed' : 'gitleaks not found',
    fix: 'brew install gitleaks',
  };
}

/** @type {readonly Check[]} */
export const CHECKS = [
  { name: 'node', run: nodeVersion },
  { name: 'dependencies', run: dependencies },
  { name: 'playwright browsers', run: browsers },
  { name: 'port', run: port },
  { name: 'offline mode', run: offline },
  { name: 'no live stripe key', run: noLiveKey },
  { name: 'gitleaks', run: gitleaks },
  { name: 'ffmpeg', run: checkFfmpeg },
];

const entry = process.argv[1];
if (
  entry !== undefined &&
  path.resolve(entry) === fileURLToPath(import.meta.url)
) {
  let failed = false;
  for (const check of CHECKS) {
    const result = await check.run();
    failed ||= !result.ok;
    console.log(
      `${result.ok ? 'PASS' : 'FAIL'}  ${check.name}  ${result.detail}`,
    );
    if (!result.ok) console.log(`      fix: ${result.fix}`);
  }
  process.exit(failed ? 1 : 0);
}
