import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { runGates, writeEvidence } from '../../scripts/run-gates.mjs';

const gates = [
  { name: 'first', script: 'exit-1' },
  { name: 'second', script: 'exit-0' },
];

const runner = (gate: { script: string }) => (gate.script === 'exit-1' ? 1 : 0);

test('keeps going after a failing gate and reports it as failed', () => {
  const result = runGates(gates, { cwd: '.', runner });
  expect(result.ok).toBe(false);
  expect(result.rows.map((row) => [row.name, row.status])).toEqual([
    ['first', 'FAIL'],
    ['second', 'PASS'],
  ]);
  for (const row of result.rows) {
    expect(row.seconds).toBeGreaterThanOrEqual(0);
  }
});

test('passes when every gate passes', () => {
  const result = runGates(gates.slice(1), { cwd: '.', runner });
  expect(result.ok).toBe(true);
});

test('writes the same table to the evidence file', () => {
  const result = runGates(gates, { cwd: '.', runner });
  const dir = mkdtempSync(path.join(tmpdir(), 'verify-'));
  try {
    const file = path.join(dir, 'a', 'verify.json');
    writeEvidence(result, file);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(result);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
