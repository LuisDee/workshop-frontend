import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

export const RUNS = 20;
export const RUNS_PER_SHARD = 3000;
export const MAX_SHARDS = 20;
export const VITEST_FILE_RUN_WEIGHT = 28;

export const TEST_FILE = /^tests\/.+\.(spec|test)\.ts$/;

/**
 * The vitest arguments that select the config a test file runs under. The
 * default config includes only `tests/unit`, so vitest finds no test when it
 * is given a file under `tests/email` without that folder's own config.
 *
 * @param {string} file
 * @returns {string[]}
 */
export function vitestConfigArgs(file) {
  return file.startsWith('tests/email/')
    ? ['--config', 'vitest.email.config.ts']
    : [];
}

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
 * @param {boolean} activeOnly
 * @returns {number}
 */
function countTests(suite, activeOnly) {
  const node =
    /** @type {{ specs?: { tests: { expectedStatus?: string }[] }[], suites?: unknown[] }} */ (
      suite
    );
  return (
    (node.specs ?? []).reduce(
      (sum, spec) =>
        sum +
        spec.tests.filter(
          (test) => !activeOnly || test.expectedStatus !== 'skipped',
        ).length,
      0,
    ) +
    (node.suites ?? []).reduce(
      /** @param {number} sum @param {unknown} child */
      (sum, child) => sum + countTests(child, activeOnly),
      0,
    )
  );
}

/** @type {(text: string) => { suites: unknown[] }} */
const parseReport = JSON.parse;

/** @type {(text: string) => { errors?: { message?: string }[] }} */
const parseErrors = JSON.parse;

/**
 * @param {{ stdout: string, stderr: string }} result
 * @returns {string}
 */
function listFailure(result) {
  /** @type {string[]} */
  const reported = [];
  try {
    const report = parseErrors(result.stdout);
    for (const error of report.errors ?? []) {
      if (error.message !== undefined) reported.push(error.message);
    }
  } catch {
    reported.push(result.stdout.trim());
  }
  return `playwright --list failed\n${result.stderr}\n${reported.join('\n')}`.trimEnd();
}

/**
 * @param {string[]} specFiles
 * @param {boolean} [activeOnly]
 * @returns {number}
 */
export function playwrightTestCount(specFiles, activeOnly = false) {
  if (specFiles.length === 0) return 0;
  const result = spawnSync(
    'npx',
    ['playwright', 'test', '--list', '--reporter=json', ...specFiles],
    { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 },
  );
  if (result.status !== 0) {
    throw new Error(listFailure(result));
  }
  const report = parseReport(result.stdout);
  return report.suites.reduce(
    /** @param {number} sum @param {unknown} suite */
    (sum, suite) => sum + countTests(suite, activeOnly),
    0,
  );
}

export const PROJECT_SECONDS_PER_TEST = Object.freeze({
  'firefox-desktop': 0.56,
  'offline-desktop': 0.32,
  'phone-iphone-17e': 0.36,
  'phone-iphone-17e-in-app': 0.32,
  'phone-iphone-17': 0.52,
  'phone-iphone-17-in-app': 0.32,
  'phone-iphone-17-pro-max': 0.35,
  'phone-iphone-17-pro-max-in-app': 0.27,
  'phone-galaxy-s24': 0.19,
  filmstrip: 110,
  sandbox: 1,
});

/**
 * @param {string} name
 * @returns {number}
 */
function secondsPerTest(name) {
  const known = /** @type {Record<string, number>} */ (
    PROJECT_SECONDS_PER_TEST
  );
  const seconds = known[name];
  if (seconds !== undefined) return seconds;
  const all = Object.values(known);
  return all.reduce((sum, value) => sum + value, 0) / all.length;
}

export const VITEST_SECONDS_PER_FILE = Object.freeze({
  'tests/unit/flake-shards.test.ts': 440,
  'tests/unit/build-guard.test.ts': 244,
  'tests/unit/home-sale-states.test.ts': 227,
  'tests/unit/seo-build.test.ts': 340,
  'tests/unit/nightly-gates.test.ts': 182,
  'tests/unit/record-derive.test.ts': 110,
  'tests/unit/faults-registry.test.ts': 81,
  'tests/unit/heavy-slots.test.ts': 221,
  'tests/unit/workshop-block-build.test.ts': 205,
  'tests/unit/media.test.ts': 199,
  'tests/unit/fake-checkout-build.test.ts': 182,
  'tests/unit/buy-link-build.test.ts': 152,
  'tests/unit/owner-text-guard.test.ts': 117,
  'tests/unit/image-sync.test.ts': 100,
  'tests/unit/receipt.test.ts': 81,
});
export const DEFAULT_VITEST_SECONDS_PER_FILE = 15;

/**
 * @param {string[]} files
 * @param {number} total
 * @returns {number[]}
 */
export function vitestShardSeconds(files, total) {
  const known = /** @type {Record<string, number>} */ (VITEST_SECONDS_PER_FILE);
  const unit = files.filter((file) => file.endsWith('.test.ts'));
  return Array.from({ length: total }, (_, at) =>
    shardOfFiles(unit, { index: at + 1, total }).reduce(
      (sum, file) => sum + (known[file] ?? DEFAULT_VITEST_SECONDS_PER_FILE),
      0,
    ),
  );
}

/**
 * @param {{ name: string, tests: number }[]} projectCounts
 * @param {number} total
 * @param {number[]} [offsets]
 * @returns {number[]}
 */
export function shardWeights(projectCounts, total, offsets = []) {
  const tests = projectCounts.reduce((sum, project) => sum + project.tests, 0);
  const cost = projectCounts.reduce(
    (sum, project) => sum + project.tests * secondsPerTest(project.name),
    0,
  );
  /** @param {number} target */
  const testsAtCost = (target) => {
    let spent = 0;
    let before = 0;
    for (const project of projectCounts) {
      const price = secondsPerTest(project.name);
      const projectCost = project.tests * price;
      if (spent + projectCost >= target) {
        return before + (target - spent) / price;
      }
      spent += projectCost;
      before += project.tests;
    }
    return tests;
  };
  const offset = (/** @type {number} */ at) => offsets[at] ?? 0;
  const spare = Array.from({ length: total }, (_, at) => offset(at)).reduce(
    (sum, value) => sum + value,
    0,
  );
  const target = (cost + spare) / total;
  const clamped = Array.from({ length: total }, (_, at) => offset(at)).some(
    (value) => value > target,
  );
  const shares = Array.from({ length: total }, (_, at) =>
    Math.max(0, target - offset(at)),
  );
  const shareTotal = shares.reduce((sum, value) => sum + value, 0);
  /** @param {number} k */
  const costBefore = (k) => {
    const taken = shares.slice(0, k).reduce((sum, value) => sum + value, 0);
    if (clamped) return shareTotal === 0 ? 0 : (taken * cost) / shareTotal;
    const held = Array.from({ length: k }, (_, at) => offset(at)).reduce(
      (sum, value) => sum + value,
      0,
    );
    return (k * (cost + spare) - total * held) / total;
  };
  const cuts = [0];
  for (let k = 1; k < total; k += 1) {
    const wanted = Math.round(testsAtCost(costBefore(k)));
    const previous = cuts[k - 1] ?? 0;
    const floor = tests >= total ? previous + 1 : previous;
    const ceiling = tests >= total ? tests - (total - k) : tests;
    cuts.push(Math.min(ceiling, Math.max(floor, wanted)));
  }
  cuts.push(tests);
  return cuts.slice(1).map((cut, at) => cut - (cuts[at] ?? 0));
}

/** @type {(text: string) => { config: { projects: { name: string }[] }, suites: unknown[] }} */
const parseListing = JSON.parse;

/**
 * @param {string[]} specFiles
 * @returns {{ name: string, tests: number }[]}
 */
export function playwrightProjectCounts(specFiles) {
  if (specFiles.length === 0) return [];
  const result = spawnSync(
    'npx',
    ['playwright', 'test', '--list', '--reporter=json', ...specFiles],
    { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 },
  );
  if (result.status !== 0) {
    throw new Error(listFailure(result));
  }
  const report = parseListing(result.stdout);
  /** @type {Map<string, number>} */
  const counts = new Map(report.config.projects.map(({ name }) => [name, 0]));
  /** @param {unknown} suite */
  const walk = (suite) => {
    const node =
      /** @type {{ specs?: { tests: { projectName: string, expectedStatus?: string }[] }[], suites?: unknown[] }} */ (
        suite
      );
    for (const spec of node.specs ?? []) {
      for (const test of spec.tests) {
        if (test.expectedStatus === 'skipped') continue;
        counts.set(test.projectName, (counts.get(test.projectName) ?? 0) + 1);
      }
    }
    for (const child of node.suites ?? []) walk(child);
  };
  for (const suite of report.suites) walk(suite);
  return [...counts].map(([name, tests]) => ({ name, tests }));
}

/**
 * @param {string[]} specFiles
 * @param {number} total
 * @param {number[]} [offsets]
 * @returns {number[]}
 */
export function playwrightShardWeights(specFiles, total, offsets) {
  const counts = playwrightProjectCounts(specFiles).map(({ name, tests }) => ({
    name,
    tests: tests * RUNS,
  }));
  const counted = counts.reduce((sum, project) => sum + project.tests, 0);
  const listed = playwrightTestCount(specFiles, true) * RUNS;
  if (counted === 0 || counted !== listed) {
    throw new Error(
      `the per-project count (${String(counted)}) is zero or differs from the listed total (${String(listed)})`,
    );
  }
  return shardWeights(counts, total, offsets);
}

/**
 * @param {string} text
 * @param {number} total
 * @returns {number[]}
 */
export function parseShardWeights(text, total) {
  const parts = text.split(':');
  const weights = parts.map(Number);
  if (
    !parts.every((part) => /^\d+$/.test(part)) ||
    weights.length !== total ||
    weights.reduce((sum, weight) => sum + weight, 0) <= 0
  ) {
    throw new Error(
      `GATE_WEIGHTS must be ${String(total)} integers separated by ":" with a sum above 0, got "${text}"`,
    );
  }
  return weights;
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
