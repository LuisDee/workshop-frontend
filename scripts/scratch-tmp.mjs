import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

const GRACE_MS = 5000;

/**
 * One fixed, short folder per worktree. Short, because unix sockets limit the
 * path length; `.noindex`, so Spotlight stays out.
 *
 * @param {string} root
 * @param {string} [tmp]
 */
export function scratchPath(root, tmp = os.tmpdir()) {
  const hash = createHash('sha1').update(root).digest('hex').slice(0, 8);
  return path.join(tmp, `workshop-verify-${hash}.noindex`);
}

/**
 * Signal a whole process group. False when the group is already gone.
 *
 * @param {number} pid
 * @param {NodeJS.Signals} signal
 */
export function killGroup(pid, signal) {
  try {
    process.kill(-pid, signal);
    return true;
  } catch {
    return false;
  }
}

/** @param {string} dir */
const remove = (dir) => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
};

/**
 * @param {string} command
 * @param {string[]} args
 * @param {{ root: string; tmp?: string; cwd?: string; env?: NodeJS.ProcessEnv; stdio?: 'inherit' | 'pipe' | 'ignore' }} options
 * @returns {Promise<{ status: number; dir: string }>}
 */
export async function runInScratchTmp(command, args, options) {
  const dir = scratchPath(options.root, options.tmp);
  remove(dir);
  mkdirSync(dir, { recursive: true });

  const child = spawn(command, args, {
    cwd: options.cwd ?? options.root,
    env: { ...process.env, ...options.env, TMPDIR: dir },
    stdio: options.stdio ?? 'inherit',
    detached: true,
  });

  /** @param {NodeJS.Signals} signal */
  const stop = (signal) => {
    const { pid } = child;
    if (pid === undefined || !killGroup(pid, 'SIGTERM')) return;
    setTimeout(() => {
      killGroup(pid, 'SIGKILL');
    }, GRACE_MS).unref();
    interrupted = signal;
  };
  /** @type {NodeJS.Signals | undefined} */
  let interrupted;
  const onInt = () => {
    stop('SIGINT');
  };
  const onTerm = () => {
    stop('SIGTERM');
  };
  process.on('SIGINT', onInt);
  process.on('SIGTERM', onTerm);

  try {
    /** @type {Promise<number>} */
    const closed = new Promise((resolve) => {
      child.on('error', () => {
        resolve(1);
      });
      child.on('close', (code) => {
        resolve(code ?? (interrupted === 'SIGINT' ? 130 : 143));
      });
    });
    return { status: await closed, dir };
  } finally {
    process.off('SIGINT', onInt);
    process.off('SIGTERM', onTerm);
    remove(dir);
  }
}
