import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { SecretStore, StoredSecret, StoreState } from './webhook-endpoint';

export interface PassResult {
  readonly status: number;
  readonly stdout: string;
}

export type PassRun = (
  args: readonly string[],
  stdin?: string,
) => Promise<PassResult>;

export class PassNotInstalled extends Error {
  constructor() {
    super('pass is not installed');
    this.name = 'PassNotInstalled';
  }
}

export const runPass: PassRun = (args, stdin) =>
  new Promise((resolve, reject) => {
    const child = spawn('pass', [...args], {
      stdio: [stdin === undefined ? 'ignore' : 'pipe', 'pipe', 'ignore'],
    });
    let stdout = '';
    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.on('error', (error) => {
      reject(
        'code' in error && error.code === 'ENOENT'
          ? new PassNotInstalled()
          : error,
      );
    });
    child.on('close', (code) => {
      resolve({ status: code ?? 1, stdout });
    });
    if (stdin !== undefined) child.stdin?.end(stdin);
  });

export const defaultStoreDir = () => path.join(os.homedir(), '.password-store');

const ENDPOINT_LINE = /^endpoint=(\S+)$/;

/** First line the secret, so `pass show <entry> | head -n 1` is the secret and nothing else. */
export const entryText = (stored: StoredSecret): string =>
  `${stored.secret}\nendpoint=${stored.endpointId}\n`;

/** The endpoint a stored two-line record belongs to, or undefined when it is not such a record. */
export function endpointOf(shown: string): string | undefined {
  const [secret, line, ...rest] = shown.trimEnd().split('\n');
  const match = line === undefined ? null : ENDPOINT_LINE.exec(line);
  return secret !== undefined &&
    secret !== '' &&
    match !== null &&
    rest.length === 0
    ? match[1]
    : undefined;
}

/**
 * The entry names the endpoint its secret belongs to, so a secret for another
 * endpoint can never read as in sync.
 */
export function createPassStore(
  entry: string,
  run: PassRun = runPass,
  storeDir: string = defaultStoreDir(),
): SecretStore {
  return {
    entry,
    async read(): Promise<StoreState> {
      if (!existsSync(path.join(storeDir, '.gpg-id'))) {
        return { kind: 'no-store' };
      }
      let shown: PassResult;
      try {
        shown = await run(['show', entry]);
      } catch (error) {
        if (error instanceof PassNotInstalled) return { kind: 'no-store' };
        throw error;
      }
      if (shown.status !== 0) {
        return existsSync(path.join(storeDir, `${entry}.gpg`))
          ? { kind: 'locked' }
          : { kind: 'entry-missing' };
      }
      const endpointId = endpointOf(shown.stdout);
      return endpointId === undefined
        ? { kind: 'locked' }
        : { kind: 'entry-for', endpointId };
    },
    async save(stored) {
      const text = entryText(stored);
      const inserted = await run(
        ['insert', '--multiline', '--force', entry],
        text,
      );
      if (inserted.status !== 0) {
        throw new Error(`pass insert exited ${String(inserted.status)}`);
      }
      const back = await run(['show', entry]);
      if (back.status !== 0 || back.stdout.trim() !== text.trim()) {
        throw new Error(
          `pass did not give back what it was given for ${entry}`,
        );
      }
    },
  };
}

export const SANDBOX_SECRET_ENTRY = 'stripe/workshop/sandbox-webhook-secret';
export const LIVE_SECRET_ENTRY = 'stripe/workshop/live-webhook-secret';
