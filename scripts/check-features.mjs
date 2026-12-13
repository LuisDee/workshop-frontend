import { execFileSync } from 'node:child_process';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const VISIBLE = ['src/pages/', 'src/components/'];
const FEATURES = '.claude/skills/verify-workshop/features/';

/**
 * @param {readonly string[]} changedPaths
 * @returns {string | undefined}
 */
export function missingFeatureFile(changedPaths) {
  const visible = changedPaths.find((file) =>
    VISIBLE.some((prefix) => file.startsWith(prefix)),
  );
  if (
    visible === undefined ||
    changedPaths.some((file) => file.startsWith(FEATURES))
  ) {
    return undefined;
  }
  return `${visible} changed what a visitor can see or do, but nothing under ${FEATURES} changed.\nAdd or update the feature file for it there.`;
}

/** @returns {string[]} */
function changedFromGit() {
  const { CI, PR_BASE_SHA = '' } = process.env;
  const inCi = CI !== undefined && CI !== '';
  if (inCi && PR_BASE_SHA === '') return [];
  const base = inCi ? PR_BASE_SHA : 'origin/main';
  return execFileSync('git', ['diff', '--name-only', `${base}...HEAD`], {
    encoding: 'utf8',
  })
    .split('\n')
    .filter((line) => line !== '');
}

const entry = process.argv[1];
if (
  entry !== undefined &&
  path.resolve(entry) === fileURLToPath(import.meta.url)
) {
  const flag = process.argv.indexOf('--changed');
  const changed = flag === -1 ? changedFromGit() : process.argv.slice(flag + 1);
  const message = missingFeatureFile(changed);
  if (message !== undefined) console.error(message);
  process.exit(message === undefined ? 0 : 1);
}
