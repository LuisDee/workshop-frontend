import { spawnSync } from 'node:child_process';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { phoneUnitCount } from './lib/phone-units.mjs';
import { loadRegistry } from './lib/registry.mjs';
import { selectGates } from './lib/affected.mjs';
import { FLAKE_PATHSPEC, MUTATION_PATHSPEC } from './lib/pathspecs.mjs';
import {
  allTestFiles,
  flakeRuns,
  shardCount,
  TEST_FILE,
} from './lib/flake.mjs';

export { FLAKE_PATHSPEC, MUTATION_PATHSPEC };

/**
 * @typedef {{ name: string; script: string; setup?: string; reads?: string[]; nightly?: boolean }} Gate
 */

export const BASE = process.env.GATES_BASE ?? 'origin/main';
export { TEST_FILE };

export const GATES_DIR =
  process.env.GATES_DIR ??
  path.join(path.dirname(fileURLToPath(import.meta.url)), 'gates');

const GATE_KEYS = new Set(['name', 'script', 'setup', 'reads', 'nightly']);

/**
 * @param {Gate} gate
 * @returns {void}
 */
function checkGate(gate) {
  const entry = /** @type {Record<string, unknown>} */ (
    /** @type {unknown} */ (gate)
  );
  for (const key of ['name', 'script']) {
    const value = entry[key];
    if (typeof value !== 'string' || value === '') {
      throw new Error(`${key} must be a non-empty string`);
    }
  }
  if (entry.setup !== undefined && typeof entry.setup !== 'string') {
    throw new Error('setup must be a string');
  }
  if (entry.nightly !== undefined && typeof entry.nightly !== 'boolean') {
    throw new Error('nightly must be a boolean');
  }
  const reads = entry.reads;
  if (
    reads !== undefined &&
    !(
      Array.isArray(reads) &&
      reads.length > 0 &&
      reads.every((item) => typeof item === 'string' && item !== '')
    )
  ) {
    throw new Error('reads must be a non-empty array of glob strings');
  }
  const extra = Object.keys(entry).filter((key) => !GATE_KEYS.has(key));
  if (extra.length > 0) {
    throw new Error(`unknown keys: ${extra.join(', ')}`);
  }
}

/** @type {readonly Gate[]} */
export const GATES = await loadRegistry(GATES_DIR, {
  label: 'gate',
  check: checkGate,
});

/** @type {readonly Gate[]} */
export const PR_GATES = GATES.filter((gate) => gate.nightly !== true);

/** @type {readonly Gate[]} */
export const NIGHTLY_GATES = GATES.filter((gate) => gate.nightly === true);

/**
 * @param {readonly Gate[]} gates
 * @param {Readonly<Record<string, number>>} [shards]
 * @returns {string}
 */
export function matrixJson(gates, shards = {}) {
  const include = gates.flatMap((gate) => {
    const total = shards[gate.name] ?? 1;
    if (total <= 1) return [gate];
    return Array.from({ length: total }, (_, at) => ({
      ...gate,
      shard: `${String(at + 1)}/${String(total)}`,
    }));
  });
  return JSON.stringify({ include });
}

/** @returns {Record<string, number>} */
function flakeShards() {
  if (!NIGHTLY_GATES.some((gate) => gate.name === 'flake')) return {};
  try {
    return { flake: shardCount(flakeRuns(allTestFiles())) };
  } catch (error) {
    console.error(
      `nightly-matrix: could not size the flake gate, using one job\n${error instanceof Error ? error.message : String(error)}`,
    );
    return {};
  }
}

/**
 * @param {string[]} args
 * @returns {string | null}
 */
function git(args) {
  const result = spawnSync('git', args, { encoding: 'utf8' });
  return result.status === 0 ? result.stdout : null;
}

/** @returns {string | null} */
export function mergeBase() {
  return git(['merge-base', BASE, 'HEAD'])?.trim() ?? null;
}

/** @returns {string} */
export function shortBase() {
  const sha = mergeBase();
  const short = sha === null ? null : git(['rev-parse', '--short', sha]);
  return short?.trim() ?? BASE;
}

/**
 * @returns {string[] | null}
 */
export function changedFiles() {
  const base = mergeBase();
  if (base === null) return null;
  const tracked = git(['diff', '--name-only', '--no-renames', base]);
  const untracked = git(['ls-files', '--others', '--exclude-standard']);
  if (tracked === null || untracked === null) return null;
  return [...new Set([...tracked.split('\n'), ...untracked.split('\n')])]
    .filter((line) => line !== '')
    .sort();
}

/** @returns {readonly Gate[]} */
export const verifyGates = () =>
  process.env.GATES_NIGHTLY === '1' ? GATES : PR_GATES;

const isFull = () => process.env.GATES_FULL === '1';

/**
 * @param {readonly Gate[]} gates
 * @param {() => string[] | null} [diff]
 * @returns {import('./lib/affected.mjs').Selection[]}
 */
export function plan(gates, diff = changedFiles) {
  const full = isFull();
  const files = full ? [] : diff();
  return selectGates(gates, files, {
    full,
    since: files === null || full ? BASE : shortBase(),
  });
}

/**
 * @param {Gate} gate
 * @param {() => string[] | null} [diff]
 * @returns {boolean}
 */
export function hasWork(gate, diff = changedFiles) {
  return whyGate(gate, diff).run;
}

/**
 * @param {Gate} gate
 * @param {() => string[] | null} [diff]
 * @returns {import('./lib/affected.mjs').Selection}
 */
export function whyGate(gate, diff = changedFiles) {
  const gates = GATES.includes(gate) ? GATES : [gate];
  const row = plan(gates, diff).find((entry) => entry.gate === gate);
  if (row === undefined) throw new Error(`no plan row for ${gate.name}`);
  return row;
}

const entry = process.argv[1];
if (
  entry !== undefined &&
  path.resolve(entry) === fileURLToPath(import.meta.url)
) {
  const [command, name] = process.argv.slice(2);
  if (command === 'matrix') {
    console.log(
      matrixJson(PR_GATES, {
        'check-the-phones': await phoneUnitCount(),
      }),
    );
  } else if (command === 'nightly-matrix') {
    console.log(matrixJson(NIGHTLY_GATES, flakeShards()));
  } else if (command === 'has-work') {
    const gate = GATES.find((candidate) => candidate.name === name);
    if (gate === undefined) {
      console.error(`No gate named ${String(name)}`);
      process.exit(2);
    }
    console.log(String(hasWork(gate)));
  } else if (command === 'why') {
    const gate = GATES.find((candidate) => candidate.name === name);
    if (gate === undefined) {
      console.error(`No gate named ${String(name)}`);
      process.exit(2);
    }
    console.log(whyGate(gate).reason);
  }
}
