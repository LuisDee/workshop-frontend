import { spawnSync } from 'node:child_process';
import process from 'node:process';

const base = 'origin/main';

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

git(['rev-parse', '--verify', '--quiet', base]);

// git diff skips untracked files: `git add -N` a new file to count it.
const changed = git([
  'diff',
  '--name-only',
  '--diff-filter=d',
  base,
  '--',
  'src/lib',
])
  .split('\n')
  .filter((file) => file.endsWith('.ts'));

if (changed.length === 0) {
  console.log(
    `No changed files under src/lib against ${base}. Nothing to mutate.`,
  );
  process.exit(0);
}

// Whole files, not line ranges: Stryker issue 6357.
// The per-file gate then scores only these files: a partial report covers
// only the changed files, so this run says nothing about the others.
const run = spawnSync(
  'node',
  ['scripts/mutation-gate.mjs', '--incremental', '--mutate', changed.join(',')],
  { stdio: 'inherit' },
);
process.exit(run.status ?? 1);
