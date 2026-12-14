import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import {
  cp,
  mkdir,
  mkdtemp,
  readdir,
  realpath,
  rm,
  stat,
  symlink,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { killGroup } from '../scratch-tmp.mjs';

export const SKIPPED = new Set([
  'node_modules',
  'dist',
  '.git',
  '.astro',
  'evidence',
  '.stryker-tmp',
  '.playwright-mcp',
  'test-results',
  'playwright-report',
]);

export const CACHES = new Set([
  '.astro',
  '.mf',
  '.vite',
  '.vite-temp',
  '.vitest-cache',
]);

export const STALE_MS = 60 * 60 * 1000;
const GRACE_MS = 15_000;

/** @type {Set<import('node:child_process').ChildProcess>} */
const children = new Set();
/** @type {Set<string>} */
const folders = new Set();
/** @type {Set<Promise<unknown>>} */
const copying = new Set();
let installed = false;
let stopping = false;

/**
 * @param {string} command
 * @param {string[]} args
 * @param {string} cwd
 * @param {Record<string, string>} [env]
 * @returns {Promise<{ status: number; stdout: string; output: string }>}
 */
export function exec(command, args, cwd, env = {}) {
  install();
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd,
      env: { ...process.env, CI: '1', ...env },
      detached: true,
    });
    children.add(child);
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (/** @type {Buffer} */ chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (/** @type {Buffer} */ chunk) => {
      stderr += chunk.toString();
    });
    child.on('error', (error) => {
      children.delete(child);
      if (!stopping) {
        resolve({
          status: 1,
          stdout,
          output: `${stdout}${stderr}${error.message}`,
        });
      }
    });
    child.on('close', (status) => {
      children.delete(child);
      if (!stopping) {
        resolve({ status: status ?? 1, stdout, output: `${stdout}${stderr}` });
      }
    });
  });
}

/** @param {string} prefix */
export async function makeTemp(prefix) {
  install();
  const parent = await mkdtemp(path.join(tmpdir(), prefix));
  folders.add(parent);
  return parent;
}

/**
 * @param {string} root
 * @param {string} prefix
 * @returns {Promise<{ parent: string; dir: string }>}
 */
export async function makeCopy(root, prefix) {
  install();
  const parent = await mkdtemp(path.join(tmpdir(), prefix));
  folders.add(parent);
  const dir = path.join(parent, 'repo.noindex');
  const copied = cp(root, dir, {
    recursive: true,
    filter: (source) => !SKIPPED.has(path.basename(source)),
  });
  copying.add(copied);
  await copied.finally(() => copying.delete(copied));
  await linkModules(root, dir);
  return { parent, dir: await realpath(dir) };
}

/**
 * Astro, Vite, Vitest and Miniflare write their caches inside node_modules.
 * One shared folder let two scratch copies write the same data-store.json at
 * once, so each copy gets its own node_modules with a link per package and a
 * private cache folder.
 * @param {string} root
 * @param {string} dir
 */
async function linkModules(root, dir) {
  const source = path.join(root, 'node_modules');
  const target = path.join(dir, 'node_modules');
  /** @type {string[]} */
  let entries;
  try {
    entries = await readdir(source);
  } catch (error) {
    if (!(error instanceof Error) || !('code' in error)) throw error;
    if (error.code !== 'ENOENT') throw error;
    return;
  }
  await mkdir(target);
  for (const entry of entries) {
    if (CACHES.has(entry)) continue;
    await symlink(path.join(source, entry), path.join(target, entry));
  }
}

/** @param {string} parent */
export async function removeCopy(parent) {
  await rm(parent, { recursive: true, force: true });
  folders.delete(parent);
}

/**
 * @param {string} prefix
 * @param {string} [base]
 * @returns {Promise<string[]>}
 */
export async function sweepStale(prefix, base = tmpdir()) {
  const now = Date.now();
  const removed = [];
  for (const name of await readdir(base)) {
    if (!name.startsWith(prefix)) continue;
    const folder = path.join(base, name);
    try {
      if (now - (await stat(folder)).mtimeMs > STALE_MS) {
        await rm(folder, { recursive: true, force: true });
        removed.push(name);
      }
    } catch {
      continue;
    }
  }
  return removed;
}

export function cleanupSync() {
  for (const folder of folders) {
    try {
      rmSync(folder, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 200,
      });
    } catch (error) {
      console.error(`could not remove ${folder}: ${String(error)}`);
    }
  }
  folders.clear();
}

/** @param {number} pid */
function groupAlive(pid) {
  try {
    process.kill(-pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** @param {number} ms */
const pause = (ms) =>
  new Promise((/** @type {(done: void) => void} */ resolve) => {
    setTimeout(resolve, ms);
  });

/** @param {import('node:child_process').ChildProcess} child */
async function stop(child) {
  const { pid } = child;
  if (pid === undefined) return;
  killGroup(pid, 'SIGINT');
  const deadline = Date.now() + GRACE_MS;
  while (groupAlive(pid) && Date.now() < deadline) await pause(100);
  if (groupAlive(pid)) killGroup(pid, 'SIGKILL');
}

/** @param {number} code */
async function die(code) {
  if (stopping) return;
  stopping = true;
  await Promise.all([...children].map(stop));
  await Promise.allSettled([...copying]);
  cleanupSync();
  process.exit(code);
}

function install() {
  if (installed) return;
  installed = true;
  process.on('SIGINT', () => void die(130));
  process.on('SIGTERM', () => void die(143));
  process.on('SIGHUP', () => void die(143));
}
