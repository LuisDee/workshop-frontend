import { spawnSync } from 'node:child_process';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

/**
 * @typedef {{ name: string; script: string; setup?: string; changes?: string[] }} Gate
 *
 * `changes` is a list of git pathspecs. A gate that has it has work to do only
 * when the pull request touches one of them; a gate without it always runs.
 */

/** The branch every diff-based gate compares against. CI sets GATES_BASE to the pull request's base branch. */
export const BASE = process.env.GATES_BASE ?? 'origin/main';
/** The files the incremental mutation gate looks at. */
export const MUTATION_PATHSPEC = 'src/lib';
/** The folder the flake gate looks at, and the files in it it repeats. */
export const FLAKE_PATHSPEC = 'tests';
export const TEST_FILE = /^tests\/.+\.(spec|test)\.ts$/;

/** @type {readonly Gate[]} */
export const GATES = [
  { name: 'lint', script: 'lint' },
  { name: 'format', script: 'format:check' },
  { name: 'typecheck', script: 'typecheck' },
  { name: 'check-the-checks', script: 'check:checks', setup: 'playwright' },
  { name: 'build', script: 'build' },
  { name: 'media', script: 'media:check', setup: 'ffmpeg' },
  { name: 'test', script: 'test', setup: 'playwright ffmpeg' },
  {
    name: 'mutation-changed',
    script: 'test:mutation:changed',
    changes: [MUTATION_PATHSPEC],
  },
  {
    name: 'flake',
    script: 'test:flake',
    setup: 'playwright',
    changes: [FLAKE_PATHSPEC],
  },
  { name: 'audit', script: 'audit' },
  { name: 'lighthouse', script: 'lighthouse', setup: 'chromium' },
  { name: 'secret-scan', script: 'secret-scan', setup: 'gitleaks' },
];

/**
 * @param {readonly Gate[]} gates
 * @returns {string}
 */
export function matrixJson(gates) {
  return JSON.stringify({ include: gates });
}

/**
 * Files changed against the base branch under the pathspecs, or null when git
 * cannot say (no `origin/main`, no repository).
 *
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
 * A gate without `changes` always has work. One with `changes` has work when
 * the diff against the base touches them, and also when git cannot tell: a gate
 * that cannot see its diff runs rather than skips. On a push to main the diff
 * against origin/main is empty, but so is the diff the gate's own script reads,
 * so skipping there loses nothing the pull request did not already check.
 *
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
