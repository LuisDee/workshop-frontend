import { expect, test } from 'vitest';
import { testCommands } from '../../scripts/test-gate.mjs';

test('with no shard the gate runs the unit tests then every browser test, as npm run test does', () => {
  expect(testCommands(null)).toEqual([
    ['npm', 'run', 'test:unit'],
    ['npm', 'run', 'test:e2e'],
  ]);
});

test('with a shard both halves run the same slice', () => {
  expect(testCommands({ index: 2, total: 3 })).toEqual([
    ['npx', 'vitest', 'run', '--shard=2/3'],
    ['node', 'scripts/heavy.mjs', 'playwright', 'test', '--shard=2/3'],
  ]);
});
