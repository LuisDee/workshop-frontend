import { spawn } from 'node:child_process';
import { accessSync, constants } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import process from 'node:process';

const INSTALL_HINT =
  'mailpit is not installed. Install it with: brew install mailpit (or put the binary on PATH, or set MAILPIT_BIN to its path).';

/**
 * @param {string} file
 * @returns {boolean}
 */
function runnable(file) {
  try {
    accessSync(file, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * The binary named by MAILPIT_BIN, or the first `mailpit` on PATH.
 * Throws with the install hint when there is none, so a missing tool is a
 * failure and never a skip.
 *
 * @returns {string}
 */
export function findMailpit() {
  const { MAILPIT_BIN: named, PATH = '' } = process.env;
  if (named !== undefined && named !== '') {
    if (!runnable(named)) {
      throw new Error(
        `MAILPIT_BIN points at ${named}, which is not an executable file. ${INSTALL_HINT}`,
      );
    }
    return named;
  }
  for (const dir of PATH.split(path.delimiter)) {
    if (dir === '') continue;
    const candidate = path.join(dir, 'mailpit');
    if (runnable(candidate)) return candidate;
  }
  throw new Error(INSTALL_HINT);
}

/**
 * @param {number} [preferred] A port to try first. Falls back to any free one.
 * @returns {Promise<number>}
 */
export function freePort(preferred) {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', (error) => {
      if (preferred === undefined) {
        reject(error);
        return;
      }
      freePort().then(resolve, reject);
    });
    server.listen(preferred ?? 0, '127.0.0.1', () => {
      const address = server.address();
      const port =
        typeof address === 'object' && address !== null ? address.port : 0;
      server.close(() => {
        resolve(port);
      });
    });
  });
}

/** @param {number} ms */
const sleep = (ms) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/**
 * @typedef {{
 *   url: string;
 *   smtpPort: number;
 *   stop: () => Promise<void>;
 * }} Mailpit
 */

/**
 * Starts a Mailpit that listens on loopback only, on ports chosen at run time,
 * and resolves once GET /readyz answers 200.
 *
 * @param {{ bin?: string; httpPort?: number; smtpPort?: number; readyMs?: number }} [options]
 * @returns {Promise<Mailpit>}
 */
export async function startMailpit(options = {}) {
  const bin = options.bin ?? findMailpit();
  const attempts = 3;
  /** @type {unknown} */
  let last;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const httpPort = await freePort(
      attempt === 1 ? options.httpPort : undefined,
    );
    const smtpPort = await freePort(
      attempt === 1 ? options.smtpPort : undefined,
    );
    try {
      return await launch(bin, httpPort, smtpPort, options.readyMs ?? 15_000);
    } catch (error) {
      last = error;
    }
  }
  throw last instanceof Error ? last : new Error(String(last));
}

/**
 * @param {string} bin
 * @param {number} httpPort
 * @param {number} smtpPort
 * @param {number} readyMs
 * @returns {Promise<Mailpit>}
 */
async function launch(bin, httpPort, smtpPort, readyMs) {
  const child = spawn(
    bin,
    [
      '--listen',
      `127.0.0.1:${String(httpPort)}`,
      '--smtp',
      `127.0.0.1:${String(smtpPort)}`,
      '--disable-version-check',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  let output = '';
  const collect = (/** @type {Buffer} */ chunk) => {
    output = (output + chunk.toString()).slice(-2000);
  };
  child.stdout.on('data', collect);
  child.stderr.on('data', collect);
  const state = { exited: false };
  child.once('exit', () => {
    state.exited = true;
  });
  child.once('error', (error) => {
    output += String(error);
    state.exited = true;
  });

  const url = `http://127.0.0.1:${String(httpPort)}`;
  const stop = () =>
    new Promise((resolve) => {
      if (state.exited) {
        resolve(undefined);
        return;
      }
      child.once('exit', () => {
        resolve(undefined);
      });
      child.kill('SIGTERM');
      setTimeout(() => {
        child.kill('SIGKILL');
      }, 3000).unref();
    }).then(() => undefined);

  const deadline = Date.now() + readyMs;
  while (Date.now() < deadline) {
    if (state.exited) break;
    try {
      const response = await fetch(`${url}/readyz`);
      if (response.status === 200) return { url, smtpPort, stop };
    } catch {
      // not listening yet
    }
    await sleep(50);
  }
  await stop();
  throw new Error(
    `mailpit did not answer /readyz within ${String(readyMs)} ms on ${url}: ${output.trim() || 'no output'}`,
  );
}

/**
 * @typedef {{ Errors: number; Links: { URL: string; StatusCode: number; Status: string }[] }} LinkCheckAnswer
 */

/**
 * Runs Mailpit's link-check on a message, asking again after `delayMs` while
 * any link comes back with StatusCode 0 (the request got no answer), up to
 * `attempts` times. Returns the last answer.
 *
 * @param {string} url
 * @param {string} id
 * @param {{ attempts?: number; delayMs?: number }} [options]
 * @returns {Promise<LinkCheckAnswer>}
 */
export async function linkCheck(url, id, options = {}) {
  const attempts = options.attempts ?? 1;
  for (let attempt = 1; ; attempt += 1) {
    const response = await fetch(`${url}/api/v1/message/${id}/link-check`);
    if (response.status !== 200) {
      throw new Error(`link-check answered ${String(response.status)}`);
    }
    /** @type {unknown} */
    const body = await response.json();
    const check = /** @type {LinkCheckAnswer} */ (body);
    const unanswered = check.Links.some((link) => link.StatusCode === 0);
    if (!unanswered || attempt >= attempts) return check;
    await sleep(options.delayMs ?? 2000);
  }
}
