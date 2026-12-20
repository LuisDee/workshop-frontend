import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const READY_MS = 120_000;
const POLL_MS = 500;
const LOG_TAIL = 4000;

/** @returns {Promise<number>} */
function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = /** @type {net.AddressInfo} */ (server.address());
      server.close(() => {
        resolve(port);
      });
    });
  });
}

/**
 * @param {number} ms
 * @returns {Promise<void>}
 */
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * @param {string} url
 * @returns {Promise<{ status: number; body: string } | undefined>}
 */
async function get(url) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    return { status: response.status, body: await response.text() };
  } catch {
    return undefined;
  }
}

/**
 * @param {string} base
 * @returns {Promise<string[]>}
 */
export async function pagesThatDoNotAnswer(base) {
  /** @type {string[]} */
  const found = [];
  const home = await get(`${base}/`);
  if (home?.status !== 200 || !/<html[\s>]/i.test(home.body)) {
    found.push(
      `/ answered ${home === undefined ? 'nothing' : `${String(home.status)} with no HTML`}`,
    );
  }
  const status = await get(`${base}/api/record/status`);
  /** @type {unknown} */
  let parsed;
  try {
    parsed = JSON.parse(status?.body ?? '');
  } catch {
    parsed = undefined;
  }
  const state =
    typeof parsed === 'object' && parsed !== null && 'state' in parsed
      ? parsed.state
      : undefined;
  if (typeof state !== 'string') {
    found.push(
      `/api/record/status answered ${status === undefined ? 'nothing' : `${String(status.status)} with no state`}`,
    );
  }
  return found;
}

/**
 * @param {number} port
 * @returns {Promise<number>}
 */
async function main(port) {
  const base = `http://127.0.0.1:${String(port)}`;
  let log = '';
  const life = { exited: false };
  const server = spawn(
    'npx',
    ['astro', 'dev', '--port', String(port), '--host', '127.0.0.1'],
    {
      cwd: root,
      detached: true,
      env: { ...process.env, ASTRO_DEV_BACKGROUND: '0', CI: '1' },
    },
  );
  for (const stream of [server.stdout, server.stderr]) {
    stream.on('data', (chunk) => {
      log = (log + String(chunk)).slice(-LOG_TAIL);
    });
  }
  server.on('exit', () => {
    life.exited = true;
  });
  const stop = () => {
    if (server.pid !== undefined && !life.exited) {
      try {
        process.kill(-server.pid, 'SIGTERM');
      } catch (error) {
        if (/** @type {NodeJS.ErrnoException} */ (error).code !== 'ESRCH')
          throw error;
      }
    }
  };
  process.on('exit', stop);
  try {
    const deadline = Date.now() + READY_MS;
    while (Date.now() < deadline && !life.exited) {
      if ((await get(`${base}/`)) !== undefined) break;
      await sleep(POLL_MS);
    }
    const found = life.exited
      ? ['the dev server exited']
      : await pagesThatDoNotAnswer(base);
    if (found.length === 0) {
      process.stdout.write('dev server answered / and /api/record/status\n');
      return 0;
    }
    process.stderr.write(
      `${found.join('\n')}\n--- end of the dev server output ---\n${log}\n`,
    );
    return 1;
  } finally {
    stop();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exit(await main(await freePort()));
}
