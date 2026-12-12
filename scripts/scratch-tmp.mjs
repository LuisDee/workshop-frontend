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

/** @param {string} dir */
const remove = (dir) => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
};

/**
 * Run a command whose temp files all land in one folder, then delete the
 * folder. The folder is emptied first, so a crashed earlier run is
 * reconciled; it is removed on exit and when this process is interrupted.
 * The command runs async in its own process group, so a signal here can
 * reach it while it is busy in a blocking call.
 *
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
    if (child.pid === undefined) return;
    try {
      process.kill(-child.pid, 'SIGTERM');
    } catch {
      return;
    }
    setTimeout(() => {
      try {
        process.kill(-(child.pid ?? 0), 'SIGKILL');
      } catch {
        // Already gone.
      }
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
