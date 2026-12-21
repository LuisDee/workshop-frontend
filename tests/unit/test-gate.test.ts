import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';

const script = path.resolve('scripts/test-gate.mjs');

function runGate(shard: string | undefined, failOn: string | undefined) {
  const dir = mkdtempSync(path.join(tmpdir(), 'test-gate-'));
  const log = path.join(dir, 'calls.log');
  writeFileSync(
    path.join(dir, 'npm'),
    `#!/bin/sh\necho "$@" >> "${log}"\n[ "$2" = "$FAIL_ON" ] && exit 7\nexit 0\n`,
  );
  chmodSync(path.join(dir, 'npm'), 0o755);
  const env: Record<string, string> = {
    PATH: `${dir}:/usr/bin:/bin`,
  };
  if (shard !== undefined) env.GATE_SHARD = shard;
  if (failOn !== undefined) env.FAIL_ON = failOn;
  const result = spawnSync(process.execPath, [script], { env });
  const calls = (() => {
    try {
      return readFileSync(log, 'utf8').trim().split('\n');
    } catch {
      return [];
    }
  })();
  return { status: result.status, calls };
}

test('with no shard the gate runs every unit and browser test', () => {
  expect(runGate(undefined, undefined)).toEqual({
    status: 0,
    calls: ['run test:unit', 'run test:e2e'],
  });
});

test('shard 2/3 reaches both the unit and the browser run', () => {
  expect(runGate('2/3', undefined)).toEqual({
    status: 0,
    calls: ['run test:unit -- --shard=2/3', 'run test:e2e -- --shard=2/3'],
  });
});

test('a failing unit run fails the gate and skips the browser run', () => {
  expect(runGate('1/3', 'test:unit')).toEqual({
    status: 7,
    calls: ['run test:unit -- --shard=1/3'],
  });
});

test('a failing browser run fails the gate with its exit code', () => {
  expect(runGate('3/3', 'test:e2e').status).toBe(7);
});
