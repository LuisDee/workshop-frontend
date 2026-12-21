import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { expect, test } from 'vitest';
import { GATES, NIGHTLY_GATES, PR_GATES } from '../../scripts/gates.mjs';
import { phoneUnitCount } from '../../scripts/lib/phone-units.mjs';

const ci = readFileSync('.github/workflows/ci.yml', 'utf8');
const workflow = parse(ci) as {
  on: Record<string, unknown>;
  jobs: Record<string, { needs?: unknown; if?: string }>;
};

function printed(command: string) {
  const out = execFileSync(process.execPath, ['scripts/gates.mjs', command], {
    encoding: 'utf8',
  });
  return (JSON.parse(out) as { include: { name: string; script: string }[] })
    .include;
}

test('the nightly gates are exactly flake, mutation-changed and the two mutant shards', () => {
  expect(NIGHTLY_GATES.map((gate) => gate.name).sort()).toEqual([
    'check-the-checks-mutants-1',
    'check-the-checks-mutants-2',
    'flake',
    'mutation-changed',
  ]);
});

test('the pull request list is every other gate and leaves out the nightly ones', () => {
  const nightly = new Set(NIGHTLY_GATES.map((gate) => gate.name));
  expect(PR_GATES.filter((gate) => nightly.has(gate.name))).toEqual([]);
  expect([...PR_GATES, ...NIGHTLY_GATES].length).toBe(GATES.length);
});

test('the pull request matrix has no nightly gate and one row for each phone and test shard', async () => {
  const names = printed('matrix').map((gate) => gate.name);
  for (const gate of NIGHTLY_GATES) expect(names).not.toContain(gate.name);
  const phoneShards = await phoneUnitCount();
  expect(names.filter((name) => name === 'check-the-phones')).toHaveLength(
    phoneShards,
  );
  const testRows = names.filter((name) => name === 'test').length;
  expect([1, 3]).toContain(testRows);
  expect(names).toHaveLength(PR_GATES.length - 2 + phoneShards + testRows);
});

test('every nightly gate script appears in the nightly matrix', () => {
  const scripts = printed('nightly-matrix').map((gate) => gate.script);
  for (const gate of NIGHTLY_GATES) expect(scripts).toContain(gate.script);
});

test('the nightly matrix holds no pull request gate', () => {
  const names = new Set(printed('nightly-matrix').map((gate) => gate.name));
  for (const gate of PR_GATES) expect(names.has(gate.name)).toBe(false);
});

test('CI runs on a schedule and on demand', () => {
  expect(workflow.on).toHaveProperty('schedule');
  expect(workflow.on).toHaveProperty('workflow_dispatch');
});

test('CI builds the nightly matrix by running nightly-matrix', () => {
  expect(ci).toContain('$(node scripts/gates.mjs nightly-matrix)');
});

test('a report job runs after the gates on the nightly events only', () => {
  const report = workflow.jobs.report;
  expect(report?.needs).toEqual(['gates', 'gate']);
  expect(report?.if).toContain('schedule');
  expect(report?.if).toContain('workflow_dispatch');
  expect(report?.if).not.toContain('pull_request');
});

test('the report job can write issues, uses no secret and no action beyond checkout and node', () => {
  const { jobs } = parse(ci) as {
    jobs: {
      report: {
        permissions: Record<string, string>;
        steps: { uses?: string }[];
      };
    };
  };
  expect(jobs.report.permissions).toEqual({
    contents: 'read',
    issues: 'write',
  });
  const uses = jobs.report.steps.flatMap((step) => step.uses ?? []);
  expect(uses.map((use) => use.split('@')[0])).toEqual([
    'actions/checkout',
    'actions/setup-node',
  ]);
  expect(ci).not.toContain('secrets.');
});

test('the flake gate installs ffmpeg, because the full suite includes the media tests', () => {
  const flake = GATES.find((gate) => gate.name === 'flake');
  expect(flake?.setup).toContain('ffmpeg');
});

test('the report job queues behind another report instead of racing it to create the issue', () => {
  const { jobs } = parse(readFileSync('.github/workflows/ci.yml', 'utf8')) as {
    jobs: Record<
      string,
      { concurrency?: { group?: string; 'cancel-in-progress'?: boolean } }
    >;
  };
  expect(jobs.report?.concurrency).toEqual({
    group: 'nightly-red-issue',
    'cancel-in-progress': false,
  });
});
