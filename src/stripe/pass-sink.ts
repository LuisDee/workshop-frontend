import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { SecretSink } from './webhook-endpoint';

export type PassRun = (
  args: readonly string[],
  stdin?: string,
) => Promise<number>;

export const runPass: PassRun = (args, stdin) =>
  new Promise((resolve, reject) => {
    const child = spawn('pass', [...args], {
      stdio: [stdin === undefined ? 'ignore' : 'pipe', 'ignore', 'ignore'],
    });
    child.on('error', (error) => {
      reject(
        'code' in error && error.code === 'ENOENT'
          ? new Error('pass is not installed')
          : error,
      );
    });
    child.on('close', (code) => {
      resolve(code ?? 1);
    });
    if (stdin !== undefined) child.stdin?.end(stdin);
  });

export const entryExistsIn =
  (storeDir: string = path.join(os.homedir(), '.password-store')) =>
  (entry: string): boolean =>
    existsSync(path.join(storeDir, `${entry}.gpg`));

export function createPassSink(
  entry: string,
  run: PassRun = runPass,
  exists: (entry: string) => boolean = entryExistsIn(),
): SecretSink {
  return {
    entry,
    async has() {
      if (!exists(entry)) return false;
      if ((await run(['show', entry])) !== 0) {
        throw new Error(
          `pass has ${entry} but could not decrypt it, so the sync will not replace the endpoint`,
        );
      }
      return true;
    },
    async save(secret) {
      const status = await run(
        ['insert', '--multiline', '--force', entry],
        secret,
      );
      if (status !== 0) throw new Error(`pass insert exited ${String(status)}`);
    },
  };
}

export const SANDBOX_SECRET_ENTRY = 'stripe/workshop/sandbox-webhook-secret';
export const LIVE_SECRET_ENTRY = 'stripe/workshop/live-webhook-secret';
