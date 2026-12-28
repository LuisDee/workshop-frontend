import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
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

  test('reach Stryker, so the nightly jobs together mutate every file', () => {
    const work = mkdtempSync(path.join(tmpdir(), 'mutation-shards-'));
    try {
      mkdirSync(path.join(work, 'scripts'));
      mkdirSync(path.join(work, 'src'));
      writeFileSync(
        path.join(work, 'scripts/mutation-gate.mjs'),
        'console.log(`gate ${JSON.stringify(process.argv.slice(2))}`);',
      );
      writeFileSync(
        path.join(work, 'stryker.config.json'),
        JSON.stringify({ mutate: ['src/*.ts'] }),
      );
      const names = ['src/a.ts', 'src/b.ts', 'src/c.ts'];
      for (const name of names) writeFileSync(path.join(work, name), name);

      const mutated = ['1/2', '2/2'].flatMap((shard) => {
        const out = execFileSync(
          process.execPath,
          [path.join(root, 'scripts/mutation-changed.mjs')],
          {
            cwd: work,
            encoding: 'utf8',
            env: {
              PATH: path.dirname(process.execPath),
              GATES_NIGHTLY: '1',
              GATE_SHARD: shard,
            },
          },
        );
        const args = JSON.parse(/^gate (.*)$/m.exec(out)?.[1] ?? '[]') as [
          string,
          string,
        ];
        expect(args[0]).toBe('--mutate');
        return args[1].split(',');
      });
      expect(mutated.sort()).toEqual(names);
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  }, 60_000);
});
