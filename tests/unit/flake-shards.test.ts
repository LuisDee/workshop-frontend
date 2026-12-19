import { fc } from '@fast-check/vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { GATES, NIGHTLY_GATES, matrixJson } from '../../scripts/gates.mjs';
import {
  MAX_SHARDS,
  RUNS_PER_SHARD,
  parseShard,
  shardCount,
  shardFromEnv,
  shardOfFiles,
} from '../../scripts/lib/flake.mjs';

const root = path.resolve('.');
const nodeBin = path.dirname(process.execPath);

describe('shardCount', () => {
  test.each([
    [0, 1],
    [1, 1],
    [RUNS_PER_SHARD, 1],
    [RUNS_PER_SHARD + 1, 2],
    [12_000, 4],
    [RUNS_PER_SHARD * MAX_SHARDS, MAX_SHARDS],
    [RUNS_PER_SHARD * MAX_SHARDS + 1, MAX_SHARDS],
    [RUNS_PER_SHARD * (MAX_SHARDS - 1) + 1, MAX_SHARDS],
    [Number.MAX_SAFE_INTEGER, MAX_SHARDS],
  ])('%i runs need %i shards', (runs, shards) => {
    expect(shardCount(runs)).toBe(shards);
  });
});

describe('the sized matrix', () => {
  const entries = (shards: Record<string, number>) =>
    (
      JSON.parse(matrixJson(GATES, shards)) as {
        include: { name: string; shard?: string }[];
      }
    ).include;

  test('expands only the flake gate into 1/n to n/n', () => {
    const include = entries({ flake: 3 });
    expect(
      include.filter((gate) => gate.name === 'flake').map((g) => g.shard),
    ).toEqual(['1/3', '2/3', '3/3']);
    const others = include.filter((gate) => gate.name !== 'flake');
    expect(others).toEqual(
      GATES.filter((gate) => gate.name !== 'flake').map((gate) => ({
        ...gate,
      })),
    );
    expect(others.some((gate) => 'shard' in gate)).toBe(false);
  });

  test('keeps one entry with no shard key when the count is 1', () => {
    expect(entries({ flake: 1 })).toEqual(GATES.map((gate) => ({ ...gate })));
    expect(entries({})).toEqual(GATES.map((gate) => ({ ...gate })));
  });

  test('the nightly matrix is the plain nightly gates in a repository with no test files', () => {
    const dir = repoWithBase();
    expect(JSON.parse(nightlyMatrix(dir))).toEqual({ include: NIGHTLY_GATES });
  }, 30_000);

  test('the nightly matrix sizes flake from every test file, not from a diff', () => {
    const dir = repoWithBase();
    mkdirSync(path.join(dir, 'tests', 'unit'), { recursive: true });
    for (let at = 0; at < 12; at += 1) {
      writeFileSync(
        path.join(dir, 'tests', 'unit', `a${String(at)}.test.ts`),
        '',
      );
    }
    git(dir, 'add', '.');
    git(dir, 'commit', '-q', '-m', 'tests');
    git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    const { include } = JSON.parse(nightlyMatrix(dir)) as {
      include: { name: string; shard?: string }[];
    };
    expect(
      include.filter((gate) => gate.name === 'flake').map((g) => g.shard),
    ).toEqual(['1/3', '2/3', '3/3']);
  }, 30_000);
});

describe('parseShard', () => {
  test('reads i/n', () => {
    expect(parseShard('2/3')).toEqual({ index: 2, total: 3 });
    expect(shardFromEnv('')).toBeNull();
    expect(shardFromEnv(undefined)).toBeNull();
  });

  test.each(['0/3', '4/3', '1', '1/0', 'a/b', '1/3/5', ' 1/3', '-1/3'])(
    'rejects %s',
    (text) => {
      expect(() => parseShard(text)).toThrow(/shard must look like/);
    },
  );
});

describe('shardOfFiles', () => {
  test('puts every file in exactly one shard', () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(fc.string({ minLength: 1 }), { maxLength: 40 }),
        fc.integer({ min: 1, max: MAX_SHARDS }),
        (files, total) => {
          const landed = Array.from({ length: total }, (_, at) =>
            shardOfFiles(files, { index: at + 1, total }),
          ).flat();
          expect([...landed].sort()).toEqual([...files].sort());
        },
      ),
    );
  });
});

function nightlyMatrix(dir: string) {
  return execFileSync(
    process.execPath,
    [path.join(root, 'scripts', 'gates.mjs'), 'nightly-matrix'],
    { cwd: dir, encoding: 'utf8', env: envFor() },
  );
}

function envFor(env: Record<string, string> = {}) {
  return {
    PATH: `${nodeBin}:/usr/bin:/bin`,
    HOME: homedir(),
    GATES_BASE: 'origin/main',
    GATES_FULL: '0',
    ...env,
  };
}

function git(cwd: string, ...args: string[]) {
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
    cwd,
    stdio: 'pipe',
  });
}

function repoWithBase() {
  const dir = mkdtempSync(path.join(tmpdir(), 'flake-'));
  git(dir, 'init', '-q', '-b', 'main');
  writeFileSync(path.join(dir, 'README.md'), 'base\n');
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', 'base');
  git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  git(dir, 'checkout', '-q', '-b', 'topic');
  return dir;
}

function repoWithFlakyLastRepeat() {
  const dir = repoWithBase();
  writeFileSync(
    path.join(dir, 'playwright.config.ts'),
    "import { defineConfig } from '@playwright/test';\nexport default defineConfig({ testDir: 'tests', fullyParallel: true, retries: 0 });\n",
  );
  mkdirSync(path.join(dir, 'tests', 'e2e'), { recursive: true });
  writeFileSync(
    path.join(dir, 'tests', 'e2e', 'flaky.spec.ts'),
    "import { test } from '@playwright/test';\ntest('fails on the last repeat only', ({}, testInfo) => {\n  if (testInfo.repeatEachIndex === 19) throw new Error('flaky');\n});\n",
  );
  symlinkSync(path.join(root, 'node_modules'), path.join(dir, 'node_modules'));
  git(dir, 'add', 'playwright.config.ts', 'tests');
  git(dir, 'commit', '-q', '-m', 'add flaky spec');
  return dir;
}

describe('a test that fails only on its 20th repeat', () => {
  const dir = repoWithFlakyLastRepeat();
  const gate = (shard?: string) =>
    spawnSync(
      process.execPath,
      [path.join(root, 'scripts', 'test-flake.mjs')],
      {
        cwd: dir,
        encoding: 'utf8',
        env: envFor(shard === undefined ? {} : { GATE_SHARD: shard }),
      },
    );

  test('fails the unsharded gate', () => {
    const result = gate();
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('test:flake RED');
  }, 120_000);

  test('fails exactly the last shard and passes the others', () => {
    const statuses = ['1/3', '2/3', '3/3'].map((shard) => ({
      shard,
      status: gate(shard).status,
    }));
    expect(statuses).toEqual([
      { shard: '1/3', status: 0 },
      { shard: '2/3', status: 0 },
      { shard: '3/3', status: 1 },
    ]);
  }, 240_000);

  test('names the shard in the red line', () => {
    expect(gate('3/3').stderr).toContain('test:flake RED [shard 3/3]');
  }, 120_000);

  test('rejects a malformed shard before running anything', () => {
    const result = gate('4/3');
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('shard must look like');
  }, 60_000);
});
