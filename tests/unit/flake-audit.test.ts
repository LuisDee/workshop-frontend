import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parse } from 'yaml';
import { expect, test } from 'vitest';

const script = path.resolve('scripts/flake-audit.mjs');

interface FakeTest {
  project?: string;
  title?: string;
  status?: 'expected' | 'unexpected' | 'flaky' | 'skipped';
  skip?: string;
}

function report(tests: FakeTest[]) {
  const count = (status: string) =>
    tests.filter((test) => (test.status ?? 'expected') === status).length;
  return {
    stats: {
      duration: 120_000,
      expected: count('expected'),
      unexpected: count('unexpected'),
      flaky: count('flaky'),
      skipped: count('skipped'),
    },
    suites: [
      {
        title: 'buy.spec.ts',
        file: 'buy.spec.ts',
        suites: [
          {
            title: 'buy',
            specs: tests.map((test) => ({
              title: test.title ?? 'pressing buy reaches checkout',
              file: 'buy.spec.ts',
              tests: [
                {
                  projectName: test.project ?? 'offline-desktop',
                  status: test.status ?? 'expected',
                  results: [],
                  annotations:
                    test.skip === undefined
                      ? []
                      : [{ type: 'skip', description: test.skip }],
                },
              ],
            })),
          },
        ],
      },
    ],
  };
}

function summary(
  shards: Record<number, FakeTest[]>,
  of: number,
  expected?: number,
) {
  const dir = mkdtempSync(path.join(tmpdir(), 'flake-audit-'));
  for (const [index, tests] of Object.entries(shards)) {
    writeFileSync(
      path.join(dir, `shard-${index}-of-${String(of)}.json`),
      JSON.stringify(report(tests)),
    );
  }
  const args = [script, 'summary', dir];
  if (expected !== undefined) args.push('--expected', String(expected));
  const result = spawnSync(process.execPath, args, { encoding: 'utf8' });
  return { status: result.status, out: result.stdout };
}

const clean = [{}, {}, {}];

test('a clean audit prints one row per shard and exits 0', () => {
  const { status, out } = summary({ 1: clean, 2: clean }, 2, 6);
  expect(status).toBe(0);
  expect(out).toContain('| 1/2 | 3 | 3 | 0 | 0 | 0 | 2.0 |');
  expect(out).toContain('| 2/2 | 3 | 3 | 0 | 0 | 0 | 2.0 |');
  expect(out).toContain('| **total** | 6 | 6 | 0 | 0 | 0 | 4.0 |');
});

test('a failed test fails the audit and is named', () => {
  const { status, out } = summary(
    {
      1: clean,
      2: [
        {},
        {
          status: 'unexpected',
          project: 'phone-iphone-17',
          title: 'link survives a 500',
        },
      ],
    },
    2,
    5,
  );
  expect(status).toBe(1);
  expect(out).toContain(
    '- phone-iphone-17 | buy.spec.ts | link survives a 500 | repeat 1',
  );
});

test('a missing shard fails the audit and is named', () => {
  const { status, out } = summary({ 1: clean }, 2);
  expect(status).toBe(1);
  expect(out).toContain('Missing shard reports: 2/2');
});

test('a flaky test fails the audit', () => {
  const { status } = summary({ 1: [{}, { status: 'flaky' }] }, 1, 2);
  expect(status).toBe(1);
});

test('a skipped test does not fail the audit and its reason is printed', () => {
  const { status, out } = summary(
    {
      1: [
        {},
        { status: 'skipped', skip: 'offline mode only', title: 'a' },
        { status: 'skipped', skip: 'offline mode only', title: 'a' },
        { status: 'skipped', skip: 'offline mode only', title: 'b' },
        { status: 'skipped', title: 'c' },
      ],
    },
    1,
    5,
  );
  expect(status).toBe(0);
  expect(out).toContain('### Skipped by design');
  expect(out).toContain('- offline mode only | 3 skipped | 2 test titles');
  expect(out).toContain('- (no reason given) | 1 skipped | 1 test titles');
  expect(out).not.toContain('count as failures');
});

test('a skip does not hide a failure or a count mismatch', () => {
  const skipped: FakeTest = { status: 'skipped', skip: 'by design' };
  expect(summary({ 1: [skipped, { status: 'unexpected' }] }, 1, 2).status).toBe(
    1,
  );
  expect(summary({ 1: [skipped, {}] }, 1, 3).status).toBe(1);
});

test('a total that differs from the expected count fails the audit', () => {
  const { status, out } = summary({ 1: clean, 2: clean }, 2, 7);
  expect(status).toBe(1);
  expect(out).toContain('Expected 7 tests across shards, got 6.');
});

test('a directory with no reports fails the audit', () => {
  expect(summary({}, 1).status).toBe(1);
});

interface Job {
  'timeout-minutes'?: number;
  needs?: string | string[];
  steps?: { run?: string }[];
}

test('the workflow is manual only and runs the suite 20 times without retries', () => {
  const workflow = parse(
    readFileSync('.github/workflows/flake-audit.yml', 'utf8'),
  ) as { on: unknown; permissions: unknown; jobs: Record<string, Job> };
  expect(workflow.on).toBe('workflow_dispatch');
  expect(workflow.permissions).toEqual({ contents: 'read' });
  const shard = workflow.jobs.shard;
  expect(shard?.['timeout-minutes']).toBe(25);
  const runs = (shard?.steps ?? []).map((step) => step.run ?? '').join('\n');
  expect(runs).toContain('--repeat-each 20');
  expect(runs).toContain('--retries 0');
  expect(runs).not.toContain('--max-failures');
});

test('the matrix command prints a JSON shard list', () => {
  const result = spawnSync(process.execPath, [script, 'matrix'], {
    encoding: 'utf8',
  });
  expect(result.status).toBe(0);
  const { include } = JSON.parse(result.stdout) as {
    include: { shard: string }[];
  };
  expect(include.map((entry) => entry.shard)).toEqual(
    include.map((_, at) => `${String(at + 1)}/${String(include.length)}`),
  );
});
