import { expect, test } from 'vitest';
import { formatRow, runGates } from '../../scripts/run-gates.mjs';

const gates = [
  { name: 'first', script: 'exit-1' },
  { name: 'second', script: 'exit-0' },
];

const runner = (gate: { script: string }) => (gate.script === 'exit-1' ? 1 : 0);

const selection = (run: boolean) =>
  gates.map((gate, index) => ({
    gate,
    run: index === 0 ? true : run,
    reason: run || index === 0 ? 'RUN reads x' : 'SKIP unchanged since abc1234',
  }));

test('reports a skipped gate with its reason and does not run it', () => {
  const started: string[] = [];
  const result = runGates(gates, {
    cwd: '.',
    selection: selection(false),
    runner: (gate) => {
      started.push(gate.name);
      return 0;
    },
  });
  expect(started).toEqual(['first']);
  expect(result.rows.map((row) => [row.name, row.status])).toEqual([
    ['first', 'PASS'],
    ['second', 'SKIP'],
  ]);
  expect(
    formatRow(result.rows[1] ?? { name: '', status: 'PASS', seconds: 0 }),
  ).toBe('SKIP  second  SKIP unchanged since abc1234');
});

test('is ok when the only non-passing rows are skips', () => {
  const only = { name: 'second', script: 'exit-0' };
  const result = runGates([only], {
    cwd: '.',
    selection: [
      {
        gate: only,
        run: false,
        reason: 'SKIP unchanged since abc1234',
      },
    ],
    runner,
  });
  expect(result.ok).toBe(true);
});

test('is not ok when a run gate fails beside a skipped one', () => {
  const result = runGates(gates, {
    cwd: '.',
    selection: selection(false),
    runner,
  });
  expect(result.ok).toBe(false);
});
