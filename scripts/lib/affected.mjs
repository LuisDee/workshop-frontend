import path from 'node:path';

/**
 * @typedef {import('../gates.mjs').Gate} Gate
 * @typedef {{ gate: Gate; run: boolean; reason: string }} Selection
 */

const GLOBAL_GLOBS = ['scripts/**', 'eslint/**', '.github/**'];
const DOCS_GLOBS = ['**/*.md', 'docs/**', 'evidence/**'];
const NOT_DOCS_GLOBS = ['src/**', '.claude/skills/**'];
const CATCH_ALL = '**';

/**
 * @param {string} file
 * @param {readonly string[]} globs
 */
const matches = (file, globs) =>
  globs.some((glob) => path.matchesGlob(file, glob));

/**
 * Anything that can change how every gate behaves: manifests, config at the
 * root, the scripts that implement gates, the lint rules and the CI file.
 *
 * @param {string} file
 * @returns {boolean}
 */
export function isGlobal(file) {
  if (!file.includes('/')) return !file.endsWith('.md');
  return matches(file, GLOBAL_GLOBS);
}

/**
 * Prose no gate reads. Markdown under src/ is content and markdown under the
 * skills folder is read by the feature check, so neither counts as docs.
 * evidence/ is where verify writes its own report.
 *
 * @param {string} file
 * @returns {boolean}
 */
export function isDocs(file) {
  return matches(file, DOCS_GLOBS) && !matches(file, NOT_DOCS_GLOBS);
}

/** @param {Gate} gate */
const readsEverything = (gate) => gate.reads?.includes(CATCH_ALL) === true;

/**
 * @param {readonly Gate[]} gates
 * @param {string[] | null} files
 * @param {{ full?: boolean; since?: string }} [options]
 * @returns {Selection[]}
 */
export function selectGates(
  gates,
  files,
  { full = false, since = 'base' } = {},
) {
  /** @param {string} reason */
  const everything = (reason) =>
    gates.map((gate) => ({ gate, run: true, reason: `RUN ${reason}` }));
  if (full) return everything('full run requested');
  if (files === null)
    return everything('no diff to compare, so everything runs');
  const global = files.find(isGlobal);
  if (global !== undefined)
    return everything(`${global} can change every gate`);
  const unmatched = files.find(
    (file) =>
      !isDocs(file) &&
      !gates.some(
        (gate) =>
          !readsEverything(gate) &&
          gate.reads !== undefined &&
          matches(file, gate.reads),
      ),
  );
  if (unmatched !== undefined) {
    return everything(`${unmatched} is read by no gate`);
  }
  return gates.map((gate) => {
    if (gate.reads === undefined) {
      return { gate, run: true, reason: 'RUN reads no declared inputs' };
    }
    const file = files.find((candidate) =>
      matches(candidate, gate.reads ?? []),
    );
    return file === undefined
      ? { gate, run: false, reason: `SKIP unchanged since ${since}` }
      : { gate, run: true, reason: `RUN reads ${file}` };
  });
}
