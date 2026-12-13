import { expect, test } from 'vitest';
import { formatScores, scoreFiles } from '../../scripts/mutation-gate.mjs';

type Status = 'Killed' | 'Survived' | 'NoCoverage' | 'CompileError';

const location = {
  start: { line: 1, column: 1 },
  end: { line: 1, column: 2 },
};

const file = (statuses: Status[]) => ({
  language: 'typescript',
  source: 'x',
  mutants: statuses.map((status, index) => ({
    id: String(index),
    mutatorName: 'seeded',
    replacement: 'y',
    location,
    status,
  })),
});

const report = (files: Record<string, Status[]>) => ({
  schemaVersion: '1',
  thresholds: { high: 95, low: 90 },
  files: Object.fromEntries(
    Object.entries(files).map(([name, statuses]) => [name, file(statuses)]),
  ),
});

const killed = (count: number) =>
  Array.from<Status>({ length: count }).fill('Killed');
const names = (result: { failing: { file: string }[] }) =>
  result.failing.map((entry) => entry.file);

test('names a small file at 50 even when the project total is above 90', () => {
  const result = scoreFiles(
    report({
      'src/lib/big.ts': killed(100),
      'src/lib/small.ts': ['Killed', 'Survived'],
    }),
    90,
  );
  expect(names(result)).toEqual(['src/lib/small.ts']);
  expect(result.scores).toEqual([
    { file: 'src/lib/big.ts', score: 100 },
    { file: 'src/lib/small.ts', score: 50 },
  ]);
});

test('names a small file whose mutants are all uncovered: it scores 0', () => {
  const result = scoreFiles(
    report({
      'src/lib/big.ts': killed(100),
      'src/lib/dead.ts': ['NoCoverage', 'NoCoverage'],
    }),
    90,
  );
  expect(names(result)).toEqual(['src/lib/dead.ts']);
  expect(result.scores.map((entry) => entry.score)).toEqual([100, 0]);
});

test('names every weak file, not just the first', () => {
  const result = scoreFiles(
    report({
      'src/lib/a.ts': ['Survived'],
      'src/lib/b.ts': killed(100),
      'src/lib/c.ts': ['Killed', 'Survived'],
    }),
    90,
  );
  expect(names(result)).toEqual(['src/lib/a.ts', 'src/lib/c.ts']);
});

test('names nothing when every file is at or above the threshold', () => {
  const result = scoreFiles(
    report({
      'src/lib/a.ts': killed(100),
      'src/lib/b.ts': [...killed(9), 'Survived'],
    }),
    90,
  );
  expect(names(result)).toEqual([]);
});

test('a file with no valid mutants scores NaN and passes on purpose', () => {
  const result = scoreFiles(
    report({
      'src/lib/types.ts': ['CompileError'],
      'src/lib/big.ts': killed(100),
    }),
    90,
  );
  expect(names(result)).toEqual([]);
  expect(formatScores(result, 90)).toEqual([
    'PASS  src/lib/big.ts  mutation score 100.00  (break under 90)',
    'PASS  src/lib/types.ts  mutation score n/a  (break under 90)',
  ]);
});

test('prints one line per file and marks the failing one', () => {
  const result = scoreFiles(
    report({ 'src/lib/big.ts': killed(100), 'src/lib/small.ts': ['Survived'] }),
    90,
  );
  expect(formatScores(result, 90)).toEqual([
    'PASS  src/lib/big.ts  mutation score 100.00  (break under 90)',
    'FAIL  src/lib/small.ts  mutation score 0.00  (break under 90)',
  ]);
});
