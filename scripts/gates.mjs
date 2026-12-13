import { spawnSync } from 'node:child_process';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { loadRegistry } from './lib/registry.mjs';
import { FLAKE_PATHSPEC, MUTATION_PATHSPEC } from './lib/pathspecs.mjs';

export { FLAKE_PATHSPEC, MUTATION_PATHSPEC };

/**
 * @typedef {{ name: string; script: string; setup?: string; changes?: string[] }} Gate
 */

export const BASE = process.env.GATES_BASE ?? 'origin/main';
export const TEST_FILE = /^tests\/.+\.(spec|test)\.ts$/;

export const GATES_DIR =
  process.env.GATES_DIR ??
  path.join(path.dirname(fileURLToPath(import.meta.url)), 'gates');

const GATE_KEYS = new Set(['name', 'script', 'setup', 'changes']);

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
  const changes = entry.changes;
  if (
    changes !== undefined &&
    !(
      Array.isArray(changes) &&
      changes.every((item) => typeof item === 'string')
    )
  ) {
    throw new Error('changes must be an array of strings');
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

/**
 * @param {readonly Gate[]} gates
 * @returns {string}
 */
export function matrixJson(gates) {
  return JSON.stringify({ include: gates });
}

/**
 * @param {readonly string[]} pathspecs
 * @returns {string[] | null}
 */
export function changedAgainstBase(pathspecs) {
  const result = spawnSync(
    'git',
    ['diff', '--name-only', `${BASE}...HEAD`, '--', ...pathspecs],
    { encoding: 'utf8' },
  );
  if (result.status !== 0) return null;
  return result.stdout.split('\n').filter((line) => line !== '');
}

/**
 * @param {Gate} gate
 * @param {(pathspecs: readonly string[]) => string[] | null} [diff]
 * @returns {boolean}
 */
export function hasWork(gate, diff = changedAgainstBase) {
  if (gate.changes === undefined) return true;
  const files = diff(gate.changes);
  return files === null || files.length > 0;
}

const entry = process.argv[1];
if (
  entry !== undefined &&
  path.resolve(entry) === fileURLToPath(import.meta.url)
) {
  const [command, name] = process.argv.slice(2);
  if (command === 'matrix') {
    console.log(matrixJson(GATES));
  } else if (command === 'has-work') {
    const gate = GATES.find((candidate) => candidate.name === name);
    if (gate === undefined) {
      console.error(`No gate named ${String(name)}`);
      process.exit(2);
    }
    console.log(String(hasWork(gate)));
  }
}
