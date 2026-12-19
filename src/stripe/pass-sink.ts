import { spawn } from 'node:child_process';
import type { SecretSink } from './webhook-endpoint';

export type PassRun = (
  args: readonly string[],
  stdin?: string,
) => Promise<number>;

/** Runs `pass` with no output kept. The secret goes in on stdin, never in an argument. */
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

export function createPassSink(
  entry: string,
  run: PassRun = runPass,
): SecretSink {
  return {
    entry,
    async has() {
      return (await run(['show', entry])) === 0;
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
