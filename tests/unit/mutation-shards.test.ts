import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import {
  filesOfShard,
  MUTATION_SHARDS,
  mutatedFiles,
  mutationShard,
} from '../../scripts/lib/mutation-shards.mjs';

const root = process.cwd();
const shards = Array.from({ length: MUTATION_SHARDS }, (_, at) => ({
  index: at + 1,
  total: MUTATION_SHARDS,
}));

describe('the nightly mutation shards', () => {
  test('together mutate every file of the Stryker config exactly once', () => {
    const dealt = shards.flatMap((shard) => filesOfShard(root, shard));
    expect([...dealt].sort()).toEqual(mutatedFiles(root));
  });

  test('find the files the config names, in every folder it names', () => {
    const files = mutatedFiles(root);
    expect(files).toEqual(
      expect.arrayContaining([
        'src/lib/price.ts',
        'src/stripe/plan.ts',
        'src/availability/read.ts',
        'src/record/reconcile.ts',
      ]),
    );
    expect(files.filter((file) => file.startsWith('src/lib/'))).toEqual(
      execFileSync('git', ['ls-files', 'src/lib'], { encoding: 'utf8' })
        .split('\n')
        .filter((file) => file.endsWith('.ts'))
        .sort(),
    );
    expect(readFileSync('stryker.config.json', 'utf8')).toContain(
      'src/lib/**/*.ts',
    );
  });

  test('give no shard an empty list, which Stryker would read as every file', () => {
    for (const shard of shards) {
      expect(filesOfShard(root, shard).length).toBeGreaterThan(0);
    }
    expect(() =>
      mutationShard([{ file: 'a.ts', size: 1 }], { index: 1, total: 2 }),
    ).toThrow(/cannot fill 2 shards/);
  });

  test('put the largest file alone when it outweighs the rest', () => {
    const files = [
      { file: 'big.ts', size: 100 },
      { file: 'a.ts', size: 10 },
      { file: 'b.ts', size: 10 },
    ];
    expect(mutationShard(files, { index: 1, total: 2 })).toEqual(['big.ts']);
    expect(mutationShard(files, { index: 2, total: 2 })).toEqual([
      'a.ts',
      'b.ts',
    ]);
  });

  test('are the rows of the nightly matrix', () => {
    const out = execFileSync(
      process.execPath,
      ['scripts/gates.mjs', 'nightly-matrix'],
      { encoding: 'utf8' },
    );
    const { include } = JSON.parse(out) as {
      include: { name: string; shard?: string }[];
    };
    expect(
      include
        .filter((gate) => gate.name === 'mutation-changed')
        .map((gate) => gate.shard),
    ).toEqual(
      shards.map(({ index, total }) => `${String(index)}/${String(total)}`),
    );
  }, 60_000);
});
