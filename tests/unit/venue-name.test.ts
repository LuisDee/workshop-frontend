import { spawnSync } from 'node:child_process';
import { expect, test } from 'vitest';

test('the wrong venue name is nowhere in the repository', () => {
  const found = spawnSync(
    'git',
    ['grep', '-il', ['play', 'ground', ' la'].join(''), '--', '.', ':!PLAN.md'],
    { encoding: 'utf8' },
  );
  expect(found.stdout.trim().split('\n').filter(Boolean)).toEqual([]);
});
