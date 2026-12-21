import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { IPHONES, slugOf } from './phones.mjs';
import { loadRegistry } from './lib/registry.mjs';
import {
  exec as run,
  makeCopy,
  removeCopy,
  sweepStale,
} from './lib/scratch-copy.mjs';

/**
 * @typedef {{ file: string; from: string; to: string }} Edit
 * @typedef {{ name: string; why: string; edits: Edit[] }} Patch
 * @typedef {'caught' | 'missed' | 'stale' | 'unproven'} Verdict
 * @typedef {(
 *   command: string,
 *   args: string[],
 *   cwd: string,
 *   env?: Record<string, string>,
 * ) => Promise<{ status: number; output: string }>} Exec
 * @typedef {{ name: string; verdict: Verdict; seconds: number; detail: string }} Row
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PREFIX = 'sabotage-';
const REPORT = 'sabotage-report.json';
const SUITE = [
  'playwright',
  'test',
  '--project=offline-desktop',
  `--project=phone-${slugOf(IPHONES[0] ?? '')}`,
  '--reporter=json',
];
const STOP_AT_FIRST_CATCH = ['--max-failures=1'];
const SHOWN = 3;

/**
 * @param {{ applied: boolean; status: number; failed: string[] }} outcome
 * @returns {Verdict}
 */
export function classify({ applied, status, failed }) {
  if (!applied) return 'stale';
  if (status === 0) return 'missed';
  return failed.length > 0 ? 'caught' : 'unproven';
}

/**
 * @typedef {{ status?: string }} Result
 * @typedef {{ projectName?: string; status?: string; results?: Result[] }} ReportTest
 * @typedef {{ title: string; file?: string; tests?: ReportTest[] }} Spec
 * @typedef {{ specs?: Spec[]; suites?: Suite[] }} Suite
 */

const BAD = new Set(['failed', 'timedOut', 'interrupted']);

/**
 * @param {Suite} suite
 * @returns {string[]}
 */
function failedIn(suite) {
  const here = (suite.specs ?? []).flatMap((spec) =>
    (spec.tests ?? [])
      .filter(
        (test) =>
          test.status === 'unexpected' ||
          (test.results ?? []).some((result) => BAD.has(result.status ?? '')),
      )
      .map(
        (test) =>
          `${test.projectName ?? 'unknown'} > ${spec.file ?? 'unknown'} > ${spec.title}`,
      ),
  );
  return [...here, ...(suite.suites ?? []).flatMap(failedIn)];
}

/** @type {(text: string) => Suite} */
const parseSuite = JSON.parse;

/**
 * @param {string} text
 * @returns {string[]}
 */
export function failedTests(text) {
  try {
    return [...new Set(failedIn(parseSuite(text)))];
  } catch {
    return [];
  }
}

/**
 * @param {string} dir
 * @returns {Promise<Patch[]>}
 */
export function loadPatches(dir) {
  return loadRegistry(dir, { label: 'patch' });
}

/**
 * @param {string} copy
 * @param {Edit[]} edits
 * @returns {Promise<string | null>}
 */
async function apply(copy, edits) {
  /** @type {Map<string, string>} */
  const next = new Map();
  for (const { file, from, to } of edits) {
    const target = path.join(copy, file);
    const text =
      next.get(target) ?? (await readFile(target, 'utf8').catch(() => ''));
    if (text.split(from).length !== 2) return file;
    next.set(
      target,
      text.replace(from, () => to),
    );
  }
  for (const [target, text] of next) await writeFile(target, text);
  return null;
}

/**
 * @param {string} copy
 * @param {Exec} exec
 * @param {boolean} [stopAtFirstFailure]
 */
async function runSuite(copy, exec, stopAtFirstFailure = false) {
  const report = path.join(copy, REPORT);
  const args = stopAtFirstFailure ? [...SUITE, ...STOP_AT_FIRST_CATCH] : SUITE;
  const { status } = await exec('npx', args, copy, {
    PLAYWRIGHT_JSON_OUTPUT_NAME: report,
  });
  const failed = failedTests(await readFile(report, 'utf8').catch(() => ''));
  return { status, failed };
}

/** @param {number} ms */
const secondsOf = (ms) => Math.round(ms / 100) / 10;

/**
 * @param {string[]} failed
 * @returns {string}
 */
function describeCatch(failed) {
  const shown = failed.slice(0, SHOWN).join('; ');
  const more =
    failed.length > SHOWN ? ` (+${String(failed.length - SHOWN)} more)` : '';
  return `${String(failed.length)} failed: ${shown}${more}`;
}

/**
 * @param {{
 *   exec?: Exec;
 *   patches: Patch[];
 *   repo?: string;
 *   log?: (line: string) => void;
 * }} options
 * @returns {Promise<{ ok: boolean; rows: Row[]; seconds: number }>}
 */
export async function runSabotage({
  exec = run,
  patches,
  repo = root,
  log = console.log,
}) {
  const start = performance.now();
  await sweepStale(PREFIX);

  const clean = await makeCopy(repo, PREFIX);
  let baseline;
  try {
    baseline = await runSuite(clean.dir, exec);
  } finally {
    await removeCopy(clean.parent);
  }
  if (baseline.status !== 0) {
    const failing = baseline.failed.slice(0, 8).join('; ');
    log(
      `BASELINE RED  the end-to-end suite fails without any patch, so no patch was run. Fix the suite first.${failing === '' ? ' The report named no failed test.' : ` Failed: ${failing}`}`,
    );
    return {
      ok: false,
      rows: [],
      seconds: secondsOf(performance.now() - start),
    };
  }

  /** @type {Row[]} */
  const rows = [];
  for (const patch of patches) {
    const began = performance.now();
    const copy = await makeCopy(repo, PREFIX);
    /** @type {Row} */
    let row;
    try {
      const stale = await apply(copy.dir, patch.edits);
      const outcome =
        stale === null
          ? await runSuite(copy.dir, exec, true)
          : { status: 1, failed: /** @type {string[]} */ ([]) };
      const verdict = classify({
        applied: stale === null,
        status: outcome.status,
        failed: outcome.failed,
      });
      /** @type {Record<Verdict, string>} */
      const detail = {
        caught: describeCatch(outcome.failed),
        missed: 'the suite passed with this break in place',
        stale: `edit did not match exactly once in ${stale ?? ''}`,
        unproven:
          'the suite failed but no test failed (the build may have broken)',
      };
      row = {
        name: patch.name,
        verdict,
        seconds: secondsOf(performance.now() - began),
        detail: detail[verdict],
      };
    } finally {
      await removeCopy(copy.parent);
    }
    rows.push(row);
    log(
      `${row.verdict.toUpperCase()}  ${row.name}  ${row.seconds.toFixed(1)}s  ${row.detail}`,
    );
  }
  const seconds = secondsOf(performance.now() - start);
  const caught = rows.filter((row) => row.verdict === 'caught').length;
  log(
    `TOTAL  ${String(caught)}/${String(rows.length)} caught  ${seconds.toFixed(1)}s`,
  );
  return { ok: caught === rows.length, rows, seconds };
}

/**
 * @param {string[]} argv
 * @returns {{ dir: string; only: string | undefined }}
 */
function parseArgs(argv) {
  let dir = path.join(root, 'scripts', 'sabotage');
  /** @type {string | undefined} */
  let only;
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === '--dir') dir = path.resolve(argv[(index += 1)] ?? dir);
    else if (argv[index] === '--only') only = argv[(index += 1)];
  }
  return { dir, only };
}

async function main() {
  const { dir, only } = parseArgs(process.argv.slice(2));
  const all = await loadPatches(dir);
  const patches =
    only === undefined ? all : all.filter(({ name }) => name === only);
  if (patches.length === 0) {
    console.log(`No patch named ${only ?? ''} in ${dir}`);
    return 1;
  }
  const { ok } = await runSabotage({ patches });
  return ok ? 0 : 1;
}

const entry = process.argv[1];
if (
  entry !== undefined &&
  path.resolve(entry) === fileURLToPath(import.meta.url)
) {
  process.exit(await main());
}
