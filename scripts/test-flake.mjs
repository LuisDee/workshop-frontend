import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import process from 'node:process';
import { BASE, TEST_FILE } from './gates.mjs';

const RUNS = 20;

/** @param {string[]} args */
function run(args) {
  const [command = '', ...rest] = args;
  return spawnSync(command, rest, {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
}

/** @param {string[]} args */
function git(args) {
  const result = run(['git', ...args]);
  if (result.status !== 0) {
    console.error(`git ${args.join(' ')} failed\n${result.stderr}`);
    process.exit(2);
  }
  return result.stdout.split('\n').filter((line) => line !== '');
}

function changedTestFiles() {
  const names = new Set([
    ...git(['diff', '--name-only', `${BASE}...HEAD`]),
    ...git(['diff', '--name-only', 'HEAD']),
    ...git(['ls-files', '--others', '--exclude-standard']),
  ]);
  return [...names]
    .filter(
      (name) =>
        TEST_FILE.test(name) &&
        !name.startsWith('tests/contract/') &&
        existsSync(name),
    )
    .sort();
}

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
  ]);
  const output = `${result.stdout}${result.stderr}`;
  process.stdout.write(output);
  if (result.status === 0) {
    console.log(
      `test:flake GREEN: ${files.join(', ')} passed ${String(RUNS)} repeats`,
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
  console.error(`test:flake RED: ${where} failed${which}`);
  return false;
}

/** @param {string} file */
function runVitest(file) {
  for (let attempt = 1; attempt <= RUNS; attempt += 1) {
    const result = run(['npx', 'vitest', 'run', file]);
    if (result.status !== 0) {
      console.error(`${result.stdout}${result.stderr}`);
      console.error(
        `test:flake RED: ${file} failed on run ${String(attempt)} of ${String(RUNS)}`,
      );
      return false;
    }
  }
  console.log(`test:flake GREEN: ${file} passed ${String(RUNS)} runs`);
  return true;
}

const files = changedTestFiles();
if (files.length === 0) {
  console.log(`test:flake: no test files changed against ${BASE}`);
  process.exit(0);
}

const playwrightFiles = files.filter((file) => file.endsWith('.spec.ts'));
const vitestFiles = files.filter((file) => file.endsWith('.test.ts'));
console.log(`test:flake: ${files.join(', ')}`);

let ok = true;
if (playwrightFiles.length > 0) ok = runPlaywright(playwrightFiles);
for (const file of vitestFiles) {
  if (!ok) break;
  ok = runVitest(file);
}
process.exit(ok ? 0 : 1);
