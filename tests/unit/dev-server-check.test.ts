import { spawn } from 'node:child_process';
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const ROOT = path.join(import.meta.dirname, '../..');
const SCRIPT = path.join(ROOT, 'scripts/check-dev-server.mjs');

// A stand-in for `npx astro dev`, printing the lines astro 7.5 prints for a background start, an existing server and a stop.
const FAKE_NPX = `#!/usr/bin/env node
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const dir = process.env.FAKE_DIR;
const args = process.argv.slice(2).filter((a) => a !== 'astro');
const mode = process.env.FAKE_MODE;
const say = (message) => process.stdout.write(JSON.stringify({ message, label: 'SKIP_FORMAT', level: 'info' }) + '\\n');
const note = (line) => fs.appendFileSync(path.join(dir, 'calls.log'), line + '\\n');
const port = Number(args[args.indexOf('--port') + 1]);
if (args[1] === 'stop') {
  note('stop');
  const file = path.join(dir, 'server.pid');
  if (!fs.existsSync(file)) return say('No dev server is running.');
  const pid = Number(fs.readFileSync(file, 'utf8'));
  if (mode !== 'leaky-stop') { try { process.kill(-pid, 'SIGTERM'); } catch {} }
  return say('Stopped dev server (pid ' + pid + ').');
}
if (args[1] === 'status') {
  return say(fs.existsSync(path.join(dir, 'server.pid')) ? 'Dev server running at x (pid 1)' : 'No dev server is running.');
}
note('start ' + args.join(' '));
if (mode === 'already') return say('Dev server already running at http://127.0.0.1:' + (process.env.FAKE_OTHER_PORT || port) + ' (pid 99999)\\n  Stop:   astro dev stop');
const listenOn = mode === 'other-port' ? Number(process.env.FAKE_OTHER_PORT) : port;
const server = [
  'const http = require("node:http");',
  'const html = ' + JSON.stringify(mode === 'html-500' ? 'html-500' : '') + ';',
  'const never = ' + JSON.stringify(mode === 'never-up') + ';',
  'if (never) { setInterval(() => {}, 1000); }',
  'else http.createServer((req, res) => {',
  '  if (req.url === "/") { res.setHeader("content-type", "text/html"); return res.end("<html><body>page</body></html>"); }',
  '  if (html) { res.statusCode = 500; res.setHeader("content-type", "text/html"); return res.end("<html>Error</html>"); }',
  '  res.statusCode = 500; res.setHeader("content-type", "application/json"); res.setHeader("cache-control", "no-store");',
  '  res.end(JSON.stringify({ state: "unreadable" }));',
  '}).listen(' + listenOn + ', "127.0.0.1");',
].join('\\n');
const child = spawn(process.execPath, ['-e', server], { detached: true, stdio: 'ignore' });
child.unref();
fs.writeFileSync(path.join(dir, 'server.pid'), String(child.pid));
setTimeout(() => { say('Dev server running at http://127.0.0.1:' + listenOn + ' (pid ' + child.pid + ')\\n  Stop:   astro dev stop'); note('reported'); }, 400);
`;

let dir: string;
let rogue: http.Server | undefined;
let rogueRequests: string[];

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'fake-npx-'));
  writeFileSync(path.join(dir, 'npx'), FAKE_NPX);
  chmodSync(path.join(dir, 'npx'), 0o755);
  rogueRequests = [];
});
afterEach(async () => {
  const pid = (() => {
    try {
      return Number(readFileSync(path.join(dir, 'server.pid'), 'utf8'));
    } catch {
      return undefined;
    }
  })();
  if (pid !== undefined && !groupIsGone(pid)) process.kill(-pid, 'SIGKILL');
  await new Promise<void>((resolve) => {
    if (rogue === undefined) resolve();
    else
      rogue.close(() => {
        resolve();
      });
  });
  rogue = undefined;
  rmSync(dir, { recursive: true, force: true });
});

function startRogue(): Promise<number> {
  return new Promise((resolve) => {
    rogue = http.createServer((request, response) => {
      rogueRequests.push(request.url ?? '');
      response.setHeader('content-type', 'application/json');
      response.end('{"state":"unreadable"}');
    });
    rogue.listen(0, '127.0.0.1', () => {
      resolve((rogue?.address() as AddressInfo).port);
    });
  });
}

function runCheck(mode: string, extra: Record<string, string> = {}) {
  const child = spawn(process.execPath, [SCRIPT], {
    cwd: ROOT,
    env: {
      HOME: homedir(),
      PATH: `${dir}:${path.dirname(process.execPath)}:/usr/bin:/bin`,
      FAKE_DIR: dir,
      FAKE_MODE: mode,
      ...extra,
    },
  });
  let out = '';
  child.stdout.on('data', (chunk: Buffer) => {
    out += chunk.toString();
  });
  child.stderr.on('data', (chunk: Buffer) => {
    out += chunk.toString();
  });
  const done = new Promise<{ code: number | null; signal: string | null }>(
    (resolve) => {
      child.on('exit', (code, signal) => {
        resolve({ code, signal });
      });
    },
  );
  return { child, done, output: () => out };
}

function serverPid(): number {
  return Number(readFileSync(path.join(dir, 'server.pid'), 'utf8'));
}

function calls(): string[] {
  try {
    return readFileSync(path.join(dir, 'calls.log'), 'utf8').trim().split('\n');
  } catch {
    return [];
  }
}

function groupIsGone(pid: number): boolean {
  try {
    process.kill(-pid, 0);
    return false;
  } catch {
    return true;
  }
}

describe('the dev server check leaves nothing running', () => {
  it('stops the server it started when the Worker answers', async () => {
    const run = runCheck('ok');
    const { code } = await run.done;
    expect(run.output()).toMatch(/Worker loaded and answered its own route/);
    expect(code).toBe(0);
    expect(groupIsGone(serverPid())).toBe(true);
    expect(calls().filter((call) => call === 'stop')).toHaveLength(1);
  });

  it('stops the server it started when the route answers an HTML error page', async () => {
    const run = runCheck('html-500');
    const { code } = await run.done;
    expect(code).toBe(1);
    expect(run.output()).toMatch(/api\/record\/status/);
    expect(groupIsGone(serverPid())).toBe(true);
  });

  it('stops the server it started when the server never comes up in time', async () => {
    const run = runCheck('never-up', { DEV_SERVER_READY_MS: '1500' });
    const { code } = await run.done;
    expect(code).toBe(1);
    expect(run.output()).toMatch(/did not answer within/);
    expect(groupIsGone(serverPid())).toBe(true);
  });

  it('kills what astro dev stop left running and fails', async () => {
    const run = runCheck('leaky-stop');
    const { code } = await run.done;
    expect(code).toBe(1);
    expect(run.output()).toMatch(/left processes .* running/);
    expect(groupIsGone(serverPid())).toBe(true);
  }, 30_000);

  it.each(['SIGINT', 'SIGTERM'] as const)(
    'stops the server it started when it receives %s',
    async (signal) => {
      const run = runCheck('never-up', { DEV_SERVER_READY_MS: '60000' });
      await vi.waitFor(() => {
        expect(calls()).toContain('reported');
      });
      run.child.kill(signal);
      const { code, signal: ended } = await run.done;
      expect(code === 0 && ended === null).toBe(false);
      expect(groupIsGone(serverPid())).toBe(true);
      expect(calls().filter((call) => call === 'stop')).toHaveLength(1);
    },
  );
});

describe('the dev server check uses the port it asked for', () => {
  it('fails, says both ports, stops its server and never asks the server on the other port', async () => {
    const other = await startRogue();
    const run = runCheck('other-port', { FAKE_OTHER_PORT: String(other) });
    const { code } = await run.done;
    expect(code).toBe(1);
    expect(run.output()).toMatch(new RegExp(String(other)));
    expect(run.output()).toMatch(/asked for port/);
    expect(rogueRequests).toEqual([]);
    expect(calls().filter((call) => call === 'stop')).toHaveLength(1);
  });

  it('fails when a server was already running, leaves it alone and never asks it', async () => {
    const held = await startRogue();
    const run = runCheck('already', { FAKE_OTHER_PORT: String(held) });
    const { code } = await run.done;
    expect(code).toBe(1);
    expect(rogueRequests).toEqual([]);
    expect(run.output()).toMatch(/already running/);
    expect(calls().filter((call) => call === 'stop')).toHaveLength(0);
  });
});
