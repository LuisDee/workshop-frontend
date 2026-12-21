import path from 'node:path';

export const BROWSER_FREE = [
  'docs/**',
  'evidence/**',
  '**/*.md',
  'scripts/**',
  'src/record/**',
  'src/email/**',
  'src/canary/**',
  'src/scheduled.ts',
  'tests/unit/**',
  'tests/email/**',
  'tests/contract/**',
];

const MARKDOWN_VISIBLE = [
  'src/**',
  '.claude/skills/**',
  'public/**',
  'tests/e2e/**',
];

export const BROWSER_DRIVERS = [
  'src/record/content-files.ts',
  'src/record/d1-ledger.ts',
  'src/record/derive.ts',
  'src/record/events.ts',
  'src/record/ledger.ts',
  'src/record/row.ts',
  'scripts/gates.mjs',
  'scripts/gates/**',
  'scripts/lib/**',
  'scripts/phones.mjs',
  'scripts/lighthouse.mjs',
  'scripts/lighthouse-variance.mjs',
  'scripts/sabotage.mjs',
  'scripts/sabotage/**',
  'scripts/scratch-tmp.mjs',
  'scripts/filmstrip.mjs',
  'scripts/heavy.mjs',
  'scripts/media.mjs',
  'scripts/images.mjs',
  'scripts/images/**',
  'scripts/video/**',
  'scripts/check-the-gates.mjs',
  'scripts/check-the-checks.mjs',
  'scripts/faults/**',
];

/**
 * @param {string} file
 * @param {readonly string[]} globs
 */
const matches = (file, globs) =>
  globs.some((glob) => path.matchesGlob(file, glob));

/**
 * @param {string} file
 * @returns {boolean}
 */
function isBrowserFree(file) {
  if (matches(file, BROWSER_DRIVERS)) return false;
  if (file.endsWith('.md') && matches(file, MARKDOWN_VISIBLE)) return false;
  return matches(file, BROWSER_FREE);
}

/**
 * @param {readonly string[] | null | undefined} files
 * @returns {boolean}
 */
export function touchesBrowser(files) {
  if (files === null || files === undefined || files.length === 0) return true;
  return !files.every(isBrowserFree);
}

/**
 * @param {string | undefined} event
 * @param {readonly string[] | null | undefined} files
 * @returns {{ run: boolean; reason: string }}
 */
export function browserDecision(event, files) {
  if (event !== 'pull_request') {
    return {
      run: true,
      reason: `the event is ${event ?? 'not set'}, not a pull request`,
    };
  }
  if (files === null || files === undefined || files.length === 0) {
    return { run: true, reason: 'no changed files to compare' };
  }
  const forcing = files.find((file) => !isBrowserFree(file));
  return forcing === undefined
    ? { run: false, reason: 'no changed file is one a browser sees' }
    : { run: true, reason: `${forcing} can change what a browser sees` };
}
