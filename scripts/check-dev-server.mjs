import { spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { judgeStatusRoute, readStartReport } from './lib/dev-server.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const READY_MS = Number(process.env.DEV_SERVER_READY_MS ?? 120_000);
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
 * `astro dev --background` hands the server to a detached process.
 * @param {string[]} args
 * @returns {Promise<{ code: number | null; output: string }>}
 */
function astro(args) {
  return new Promise((resolve) => {
    const child = spawn('npx', ['astro', 'dev', ...args, '--json'], {
      cwd: root,
      detached: true,
      env: { ...process.env, CI: '1' },
    });
    let output = '';
    for (const stream of [child.stdout, child.stderr]) {
      stream.on('data', (chunk) => {
        output += String(chunk);
      });
    }
    child.on('error', (error) => {
      resolve({ code: null, output: `${output}${error.message}` });
    });
    child.on('close', (code) => {
      resolve({ code, output });
    });
  });
}

/** @returns {string} */
function serverLog() {
  try {
    return readFileSync(path.join(root, '.astro/dev.log'), 'utf8').slice(
      -LOG_TAIL,
    );
  } catch {
    return '';
  }
}

/**
 * @param {string} url
 * @returns {Promise<{ status: number; body: string; contentType: string | null; cacheControl: string | null } | undefined>}
 */
async function get(url) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    return {
      status: response.status,
      body: await response.text(),
      contentType: response.headers.get('content-type'),
      cacheControl: response.headers.get('cache-control'),
    };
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
  const vite = await createServer({
    root,
    appType: 'custom',
    server: { middlewareMode: true },
    logLevel: 'error',
    optimizeDeps: { noDiscovery: true },
  });
  try {
    /** @type {typeof import('../src/record/status')} */
    const { parseStatus } = await vite.ssrLoadModule('/src/record/status.ts');
    const verdict = judgeStatusRoute(
      (await get(`${base}/api/record/status`)) ?? {
        status: null,
        body: null,
        contentType: null,
        cacheControl: null,
      },
      parseStatus,
    );
    if (verdict.healthy) {
      process.stdout.write(`dev server: ${verdict.say}\n`);
    } else {
      found.push(`/api/record/status ${verdict.say}`);
    }
  } finally {
    await vite.close();
  }
  return found;
}

const run = {
  /** @type {number | undefined} */ pid: undefined,
  stopped: false,
  leaked: false,
  /** @type {number | undefined} */ signalled: undefined,
};

/** @param {number} pid */
function groupIsAlive(pid) {
  try {
    process.kill(-pid, 0);
    return true;
  } catch {
    return false;
  }
}

function stopServer() {
  if (run.pid === undefined || run.stopped) return;
  run.stopped = true;
  const pid = run.pid;
  spawnSync('npx', ['astro', 'dev', 'stop', '--json'], {
    cwd: root,
    timeout: 30_000,
  });
  for (let waited = 0; groupIsAlive(pid) && waited < 3000; waited += 100) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
  }
  if (groupIsAlive(pid)) {
    process.kill(-pid, 'SIGKILL');
    run.leaked = true;
    process.stderr.write(
      `astro dev stop left processes of group ${String(pid)} running, so they were killed\n`,
    );
  }
}

for (const [name, number] of /** @type {const} */ ([
  ['SIGINT', 2],
  ['SIGTERM', 15],
  ['SIGHUP', 1],
])) {
  process.on(name, () => {
    run.signalled = 128 + number;
    if (run.pid !== undefined) process.exit(run.signalled);
  });
}
process.on('exit', stopServer);

/**
 * @param {number} port
 * @returns {Promise<number>}
 */
async function main(port) {
  const started = await astro([
    '--background',
    '--port',
    String(port),
    '--host',
    '127.0.0.1',
  ]);
  const report = readStartReport(started.output);
  if (report !== undefined && !report.existing) run.pid = report.pid;
  if (run.signalled !== undefined) {
    stopServer();
    return run.signalled;
  }
  if (report === undefined) {
    process.stderr.write(
      `astro dev --background did not report a server (exit ${String(started.code)})\n${started.output}\n--- end of the dev server output ---\n${serverLog()}\n`,
    );
    return 1;
  }
  if (report.existing) {
    process.stderr.write(
      `a dev server was already running at ${report.url} (pid ${String(report.pid)}), so this check did not start one and asked it nothing. Stop it with astro dev stop and run the check again.\n`,
    );
    return 1;
  }
  const base = `http://127.0.0.1:${String(port)}`;
  if (new URL(report.url).port !== String(port)) {
    process.stderr.write(
      `asked for port ${String(port)}, but the dev server came up at ${report.url}, so the port was held. Nothing was asked of it.\n`,
    );
    return 1;
  }
  const deadline = Date.now() + READY_MS;
  let up = false;
  let exited = false;
  while (Date.now() < deadline) {
    if ((await get(`${base}/`)) !== undefined) {
      up = true;
      break;
    }
    try {
      process.kill(report.pid, 0);
    } catch {
      exited = true;
      break;
    }
    await sleep(POLL_MS);
  }
  const found = up
    ? await pagesThatDoNotAnswer(base)
    : [
        exited
          ? 'the dev server exited'
          : `the dev server did not answer within ${String(READY_MS)} ms`,
      ];
  if (found.length === 0) {
    process.stdout.write(
      'dev server: / answered HTML and /api/record/status answered as the status handler\n',
    );
    return 0;
  }
  process.stderr.write(
    `${found.join('\n')}\n--- end of the dev server output ---\n${serverLog()}\n`,
  );
  return 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = await main(await freePort());
  } finally {
    stopServer();
  }
  process.exit(run.signalled ?? (run.leaked ? 1 : process.exitCode));
}
