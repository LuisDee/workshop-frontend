import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

export const RUNS = 20;
export const RUNS_PER_SHARD = 3000;
export const MAX_SHARDS = 16;
export const VITEST_FILE_RUN_WEIGHT = 28;

export const TEST_FILE = /^tests\/.+\.(spec|test)\.ts$/;

/**
 * @typedef {{ index: number, total: number }} Shard
 */

/**
 * @param {number} runs
 * @returns {number}
 */
export function shardCount(runs) {
  return Math.min(MAX_SHARDS, Math.max(1, Math.ceil(runs / RUNS_PER_SHARD)));
}

/**
 * @param {string} text
 * @returns {Shard}
 */
export function parseShard(text) {
  const match = /^([1-9]\d*)\/([1-9]\d*)$/.exec(text);
  const index = Number(match?.[1]);
  const total = Number(match?.[2]);
  if (match === null || index > total) {
    throw new Error(`shard must look like i/n with 1 <= i <= n, got "${text}"`);
  }
  return { index, total };
}

/**
 * @param {string | undefined} text
 * @returns {Shard | null}
 */
export function shardFromEnv(text) {
  return text === undefined || text === '' ? null : parseShard(text);
}

/**
 * @template T
 * @param {T[]} files
 * @param {Shard} shard
 * @returns {T[]}
 */
export function shardOfFiles(files, shard) {
  return files.filter((_, at) => at % shard.total === shard.index - 1);
}

/**
 * @param {string[]} names
 * @returns {string[]}
 */
function testFilesAmong(names) {
  return names
    .filter(
      (name) =>
        TEST_FILE.test(name) &&
        !name.startsWith('tests/contract/') &&
        existsSync(name),
    )
    .sort();
}

/** @returns {string[]} */
export function allTestFiles() {
  const result = spawnSync('git', ['ls-files'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.status !== 0) {
    throw new Error(`git ls-files failed\n${result.stderr}`);
  }
  return testFilesAmong(result.stdout.split('\n'));
}

/**
 * @param {string} base
 * @returns {string[]}
 */
export function changedTestFiles(base) {
  /** @param {string[]} args */
  const git = (args) => {
    const result = spawnSync('git', args, {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
    if (result.status !== 0) {
      throw new Error(`git ${args.join(' ')} failed\n${result.stderr}`);
    }
    return result.stdout.split('\n').filter((line) => line !== '');
  };
  const names = new Set([
    ...git(['diff', '--name-only', `${base}...HEAD`]),
    ...git(['diff', '--name-only', 'HEAD']),
    ...git(['ls-files', '--others', '--exclude-standard']),
  ]);
  return testFilesAmong([...names]);
}

/**
 * @param {unknown} suite
 * @returns {number}
 */
function countTests(suite) {
  const node =
    /** @type {{ specs?: { tests: unknown[] }[], suites?: unknown[] }} */ (
      suite
    );
  return (
    (node.specs ?? []).reduce((sum, spec) => sum + spec.tests.length, 0) +
    (node.suites ?? []).reduce(
      /** @param {number} sum @param {unknown} child */
      (sum, child) => sum + countTests(child),
      0,
    )
  );
}

/** @type {(text: string) => { suites: unknown[] }} */
const parseReport = JSON.parse;

/**
 * @param {string[]} specFiles
 * @returns {number}
 */
export function playwrightTestCount(specFiles) {
  if (specFiles.length === 0) return 0;
  const result = spawnSync(
    'npx',
    ['playwright', 'test', '--list', '--reporter=json', ...specFiles],
    { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 },
  );
  if (result.status !== 0) {
    throw new Error(`playwright --list failed\n${result.stderr}`);
  }
  const report = parseReport(result.stdout);
  return report.suites.reduce(
    /** @param {number} sum @param {unknown} suite */
    (sum, suite) => sum + countTests(suite),
    0,
  );
}

/**
 * @param {string[]} files
 * @returns {number}
 */
export function flakeRuns(files) {
  const specs = files.filter((file) => file.endsWith('.spec.ts'));
  const unit = files.filter((file) => file.endsWith('.test.ts'));
  return (
    playwrightTestCount(specs) * RUNS +
    unit.length * RUNS * VITEST_FILE_RUN_WEIGHT
  );
}
