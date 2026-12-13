import { spawnSync } from 'node:child_process';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

/**
 * @typedef {{ name: string; script: string; setup?: string; changes?: string[] }} Gate
 */

export const BASE = process.env.GATES_BASE ?? 'origin/main';
export const MUTATION_PATHSPEC = 'src/lib';
export const FLAKE_PATHSPEC = 'tests';
export const TEST_FILE = /^tests\/.+\.(spec|test)\.ts$/;

/** @type {readonly Gate[]} */
export const GATES = [
  { name: 'lint', script: 'lint' },
  { name: 'format', script: 'format:check' },
  { name: 'typecheck', script: 'typecheck' },
  {
    name: 'check-the-checks',
    script: 'check:checks:core',
    setup: 'playwright',
  },
  {
    name: 'check-the-checks-commands',
    script: 'check:checks:commands',
    setup: 'playwright',
  },
  {
    name: 'check-the-checks-mutants-1',
    script: 'check:checks:mutants:1',
    setup: 'playwright',
  },
  {
    name: 'check-the-checks-mutants-2',
    script: 'check:checks:mutants:2',
    setup: 'playwright',
  },
  { name: 'check-the-gates', script: 'check:gates', setup: 'playwright' },
  { name: 'check-the-phones', script: 'check:phones', setup: 'playwright' },
  { name: 'commit-credit', script: 'check:credit' },
  { name: 'features', script: 'check:features' },
  { name: 'build', script: 'build' },
  { name: 'media', script: 'media:check', setup: 'ffmpeg' },
  { name: 'images', script: 'images:check' },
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
  { name: 'sabotage', script: 'sabotage', setup: 'playwright' },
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
