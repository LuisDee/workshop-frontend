import { spawnSync } from 'node:child_process';
import process from 'node:process';
import { BASE } from './gates.mjs';
import {
  allTestFiles,
  changedTestFiles,
  RUNS,
  shardFromEnv,
  shardOfFiles,
} from './lib/flake.mjs';

/** @param {string[]} args */
function run(args) {
  const [command = '', ...rest] = args;
  return spawnSync(command, rest, {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
}

const { GATE_SHARD } = process.env;

/** @type {import('./lib/flake.mjs').Shard | null} */
let shard;
try {
  shard = shardFromEnv(GATE_SHARD);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(2);
}
const tag =
  shard === null
    ? ''
    : ` [shard ${String(shard.index)}/${String(shard.total)}]`;

/** @param {string[]} files */
function runPlaywright(files) {
  const result = run([
    'npx',
    'playwright',
    'test',
    ...files,
    '--repeat-each',
    String(RUNS),
    '--retries',
    '0',
    '--max-failures',
    '1',
    ...(shard === null
      ? []
      : [
          `--shard=${String(shard.index)}/${String(shard.total)}`,
          '--pass-with-no-tests',
        ]),
  ]);
  const output = `${result.stdout}${result.stderr}`;
  process.stdout.write(output);
  if (result.status === 0) {
    console.log(
      `test:flake GREEN${tag}: ${files.join(', ')} passed ${String(RUNS)} repeats`,
    );
    return true;
  }
  const failing = /^\s+\d+ failed\n\s+\[.+?\] › (.+?):\d+/m.exec(output)?.[1];
  const repeat = /-repeat(\d+)\//.exec(output)?.[1];
  const where = failing ?? files.join(', ');
  const which =
    repeat === undefined
      ? ''
      : ` on run ${String(Number(repeat) + 1)} of ${String(RUNS)}`;
  console.error(`test:flake RED${tag}: ${where} failed${which}`);
  return false;
}

/** @param {string} file */
function runVitest(file) {
  for (let attempt = 1; attempt <= RUNS; attempt += 1) {
    const result = run(['npx', 'vitest', 'run', file]);
    if (result.status !== 0) {
      console.error(`${result.stdout}${result.stderr}`);
      console.error(
        `test:flake RED${tag}: ${file} failed on run ${String(attempt)} of ${String(RUNS)}`,
      );
      return false;
    }
  }
  console.log(`test:flake GREEN${tag}: ${file} passed ${String(RUNS)} runs`);
  return true;
}

/** @type {string[]} */
let files;
try {
  files =
    process.env.GATES_NIGHTLY === '1' ? allTestFiles() : changedTestFiles(BASE);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(2);
}
if (files.length === 0) {
  console.log(`test:flake: no test files changed against ${BASE}`);
  process.exit(0);
}

const playwrightFiles = files.filter((file) => file.endsWith('.spec.ts'));
const allVitestFiles = files.filter((file) => file.endsWith('.test.ts'));
const vitestFiles =
  shard === null ? allVitestFiles : shardOfFiles(allVitestFiles, shard);
console.log(`test:flake${tag}: ${files.join(', ')}`);

let ok = true;
if (playwrightFiles.length > 0) ok = runPlaywright(playwrightFiles);
for (const file of vitestFiles) {
  if (!ok) break;
  ok = runVitest(file);
}
process.exit(ok ? 0 : 1);
