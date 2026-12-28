import { spawnSync } from 'node:child_process';
import process from 'node:process';
import { BASE as base, MUTATION_PATHSPEC } from './gates.mjs';
import { shardFromEnv } from './lib/flake.mjs';
import { filesOfShard } from './lib/mutation-shards.mjs';

/**
 * @param {string[]} args
 * @returns {string}
 */
function git(args) {
  const result = spawnSync('git', args, { encoding: 'utf8' });
  if (result.status !== 0) {
    console.error(`git ${args.join(' ')} failed:\n${result.stderr}`);
    process.exit(1);
  }
  return result.stdout;
}

if (process.env.GATES_NIGHTLY === '1') {
  const shard = shardFromEnv(process.env.GATE_SHARD);
  const files = shard === null ? [] : filesOfShard(process.cwd(), shard);
  if (shard !== null) {
    console.log(
      `shard ${String(shard.index)}/${String(shard.total)}: ${files.join(', ')}`,
    );
  }
  const full = spawnSync(
    'node',
    [
      'scripts/mutation-gate.mjs',
      ...(shard === null ? [] : ['--mutate', files.join(',')]),
    ],
    { stdio: 'inherit' },
  );
  process.exit(full.status ?? 1);
}

git(['rev-parse', '--verify', '--quiet', base]);

// git diff skips untracked files: `git add -N` a new file to count it.
const changed = git([
  'diff',
  '--name-only',
  '--diff-filter=d',
  base,
  '--',
  MUTATION_PATHSPEC,
])
  .split('\n')
  .filter((file) => file.endsWith('.ts'));

if (changed.length === 0) {
  console.log(
    `No changed files under ${MUTATION_PATHSPEC} against ${base}. Nothing to mutate.`,
  );
  process.exit(0);
}

// Whole files, not line ranges: Stryker issue 6357.
const run = spawnSync(
  'node',
  ['scripts/mutation-gate.mjs', '--incremental', '--mutate', changed.join(',')],
  { stdio: 'inherit' },
);
process.exit(run.status ?? 1);
