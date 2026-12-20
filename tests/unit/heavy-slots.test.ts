import { spawn, type ChildProcess } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { queueDir } from '../../scripts/lib/slots.mjs';

const HEAVY = path.resolve('scripts/heavy.mjs');
const NODE = process.execPath;
const WAITING = /waiting for a heavy-run slot, held by pid (\d+) \(.+\) in .+/;

interface Run {
  child: ChildProcess;
  stderr: () => string;
  done: Promise<number | null>;
}

let dir = '';
let log = '';
let spawned: ChildProcess[] = [];
let strayPids: number[] = [];

async function freePorts(count: number): Promise<number[]> {
  const servers = Array.from({ length: count }, () => createServer());
  const ports = await Promise.all(
    servers.map(
      (server) =>
        new Promise<number>((resolve) => {
          server.listen(0, '127.0.0.1', () => {
            const address = server.address();
            resolve(typeof address === 'object' && address ? address.port : 0);
          });
        }),
    ),
  );
  await Promise.all(
    servers.map((server) => new Promise((resolve) => server.close(resolve))),
  );
  return ports;
}

function heavy(
  args: string[],
  ports: number[],
  extra: Record<string, string> = {},
): Run {
  const child = spawn(NODE, [HEAVY, ...args], {
    env: {
      HEAVY_SLOT_PORTS: ports.join(','),
      HEAVY_SLOT_POLL_MS: '100',
      ...extra,
    },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  spawned.push(child);
  let err = '';
  child.stderr.on('data', (chunk: Buffer) => {
    err += chunk.toString();
  });
  const done = new Promise<number | null>((resolve) => {
    child.on('exit', (code) => {
      resolve(code);
    });
  });
  return { child, stderr: () => err, done };
}

function writeWorker(): string {
  const file = path.join(dir, 'worker.mjs');
  writeFileSync(
    file,
    `import { appendFileSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';
const [logFile, id, ms, code] = process.argv.slice(2);
appendFileSync(logFile, 'start ' + id + ' pid ' + process.pid + '\\n');
if (ms === 'gate') {
  const until = Date.now() + 60000;
  while (!existsSync(dirname(logFile) + '/go') && Date.now() < until) await new Promise((r) => setTimeout(r, 20));
} else {
  await new Promise((r) => setTimeout(r, Number(ms)));
}
appendFileSync(logFile, 'end ' + id + '\\n');
process.exit(Number(code ?? 0));
`,
  );
  return file;
}

function lines(): string[] {
  return readFileSync(log, 'utf8').split('\n').filter(Boolean);
}

function started(): string[] {
  return lines().filter((line) => line.startsWith('start'));
}

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'heavy-'));
  log = path.join(dir, 'log');
  writeFileSync(log, '');
});

afterEach(() => {
  for (const child of spawned) child.kill('SIGKILL');
  for (const pid of strayPids) {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      // already gone
    }
  }
  spawned = [];
  strayPids = [];
  rmSync(dir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

describe('heavy slots', () => {
  test('four runs on two slots never overlap more than two, and a waiting run names the holder', async () => {
    const ports = await freePorts(2);
    const worker = writeWorker();
    const runs = [1, 2, 3, 4].map((id) =>
      heavy([NODE, worker, log, String(id), 'gate'], ports),
    );
    await vi.waitFor(
      () => {
        expect(started()).toHaveLength(2);
        expect(runs.filter((run) => WAITING.test(run.stderr()))).toHaveLength(
          2,
        );
      },
      { timeout: 20_000 },
    );
    expect(started()).toHaveLength(2);
    writeFileSync(path.join(dir, 'go'), '');
    expect(await Promise.all(runs.map((run) => run.done))).toEqual([
      0, 0, 0, 0,
    ]);

    let live = 0;
    let peak = 0;
    for (const line of lines()) {
      if (line.startsWith('start')) live += 1;
      if (line.startsWith('end')) live -= 1;
      peak = Math.max(peak, live);
    }
    expect(peak).toBe(2);

    const waiting = runs
      .map((run) => run.stderr())
      .filter((text) => text !== '');
    expect(waiting).toHaveLength(2);
    for (const text of waiting) {
      expect(text.trim().split('\n')).toHaveLength(1);
      expect(text).toMatch(WAITING);
    }
    const holders = runs
      .filter((run) => run.stderr() === '')
      .map((run) => String(run.child.pid));
    expect(holders).toHaveLength(2);
    for (const text of waiting) {
      expect(holders).toContain(WAITING.exec(text)?.[1]);
    }
  }, 30_000);

  test('a slot whose holder was killed with SIGKILL is reclaimed', async () => {
    const ports = await freePorts(1);
    const worker = writeWorker();
    const holder = heavy([NODE, worker, log, 'holder', '60000'], ports);
    await vi.waitFor(() => {
      expect(started()).toHaveLength(1);
    });
    const stray = /pid (\d+)/.exec(started()[0] ?? '')?.[1];
    strayPids.push(Number(stray));
    holder.child.kill('SIGKILL');
    await holder.done;

    const next = heavy([NODE, worker, log, 'next', '100'], ports);
    expect(await next.done).toBe(0);
    expect(lines()).toContain('end next');
  }, 15_000);

  test('the run that waited longest gets the slot, whatever its poll interval', async () => {
    const ports = await freePorts(1);
    const worker = writeWorker();
    const holder = heavy([NODE, worker, log, 'holder', '2500'], ports);
    await vi.waitFor(() => {
      expect(started()).toHaveLength(1);
    });
    const older = heavy([NODE, worker, log, 'older', '300'], ports, {
      HEAVY_SLOT_POLL_MS: '1000',
    });
    await vi.waitFor(() => {
      expect(older.stderr()).toMatch(WAITING);
    });
    const newer = heavy([NODE, worker, log, 'newer', '300'], ports, {
      HEAVY_SLOT_POLL_MS: '50',
    });
    await vi.waitFor(() => {
      expect(newer.stderr()).toMatch(WAITING);
    });
    expect(await Promise.all([holder.done, older.done, newer.done])).toEqual([
      0, 0, 0,
    ]);
    expect(started().map((line) => line.split(' ')[1])).toEqual([
      'holder',
      'older',
      'newer',
    ]);
  }, 30_000);

  test('a waiter killed in the queue does not block the one behind it', async () => {
    const ports = await freePorts(1);
    const worker = writeWorker();
    const holder = heavy([NODE, worker, log, 'holder', '2500'], ports);
    await vi.waitFor(() => {
      expect(started()).toHaveLength(1);
    });
    const older = heavy([NODE, worker, log, 'older', '300'], ports);
    await vi.waitFor(() => {
      expect(older.stderr()).toMatch(WAITING);
    });
    const newer = heavy([NODE, worker, log, 'newer', '300'], ports);
    await vi.waitFor(() => {
      expect(newer.stderr()).toMatch(WAITING);
    });
    older.child.kill('SIGKILL');
    await older.done;
    expect(await Promise.all([holder.done, newer.done])).toEqual([0, 0]);
    expect(started().map((line) => line.split(' ')[1])).toEqual([
      'holder',
      'newer',
    ]);
  }, 30_000);

  test('a ticket whose owner is gone does not hold up the queue', async () => {
    const [slot, ghost] = await freePorts(2);
    const ports = [slot ?? 0];
    const folder = queueDir(ports);
    mkdirSync(folder, { recursive: true });
    writeFileSync(
      path.join(folder, '000000000000001-dead.json'),
      JSON.stringify({ port: ghost, id: 'dead' }),
    );
    const worker = writeWorker();
    const run = heavy([NODE, worker, log, 'run', '100'], ports);
    expect(await run.done).toBe(0);
    expect(lines()).toContain('end run');
    rmSync(folder, { recursive: true, force: true });
  }, 15_000);

  test('CI runs are not limited', async () => {
    const ports = await freePorts(1);
    const worker = writeWorker();
    const runs = [1, 2, 3].map((id) =>
      heavy([NODE, worker, log, String(id), '700'], ports, { CI: '1' }),
    );
    await vi.waitFor(() => {
      expect(started()).toHaveLength(3);
    });
    expect(lines().some((line) => line.startsWith('end'))).toBe(false);
    expect(await Promise.all(runs.map((run) => run.done))).toEqual([0, 0, 0]);
    expect(runs.map((run) => run.stderr())).toEqual(['', '', '']);
  }, 15_000);

  test('a heavy run started inside a heavy run does not deadlock', async () => {
    const ports = await freePorts(1);
    const worker = writeWorker();
    const outer = path.join(dir, 'outer.mjs');
    writeFileSync(
      outer,
      `import { spawnSync } from 'node:child_process';
const r = spawnSync(process.execPath, [${JSON.stringify(HEAVY)}, process.execPath, ${JSON.stringify(worker)}, ${JSON.stringify(log)}, 'inner', '100'], { stdio: 'inherit', env: { ...process.env } });
process.exit(r.status ?? 1);
`,
    );
    const run = heavy([NODE, outer], ports);
    expect(await run.done).toBe(0);
    expect(lines()).toContain('end inner');
  }, 15_000);

  test('the exit code of the command is passed through', async () => {
    const ports = await freePorts(1);
    const worker = writeWorker();
    const run = heavy([NODE, worker, log, 'x', '10', '3'], ports);
    expect(await run.done).toBe(3);
  }, 15_000);
});

describe('playwright workers', () => {
  async function workersWith(ci: string | undefined) {
    vi.resetModules();
    vi.stubEnv('CI', ci);
    const config = await import('../../playwright.config');
    return config.default.workers;
  }

  test('locally two workers, in CI the Playwright default', async () => {
    expect(await workersWith(undefined)).toBe(2);
    expect(await workersWith('1')).toBeUndefined();
  });
});
