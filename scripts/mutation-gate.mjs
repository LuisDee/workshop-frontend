import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { calculateMutationTestMetrics } from 'mutation-testing-metrics';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * @typedef {Parameters<typeof calculateMutationTestMetrics>[0]} Report
 * @typedef {{ file: string; score: number }} FileScore
 */

/**
 * Stryker's `thresholds.break` judges only the project total, so one small
 * file with weak tests hides behind big, well-tested ones. Score every file.
 * A file with no valid mutants scores NaN: nothing to test, so it passes.
 * A file whose mutants are all NoCoverage scores 0 and fails.
 *
 * @param {Report} report
 * @param {number} threshold
 * @returns {{ scores: FileScore[]; failing: FileScore[] }}
 */
export function scoreFiles(report, threshold) {
  const { systemUnderTestMetrics } = calculateMutationTestMetrics(report);
  /** @type {FileScore[]} */
  const scores = [];
  /** @param {typeof systemUnderTestMetrics} node */
  const walk = (node) => {
    if (node.file === undefined) {
      for (const child of node.childResults) walk(child);
    } else {
      scores.push({ file: node.file.name, score: node.metrics.mutationScore });
    }
  };
  walk(systemUnderTestMetrics);
  scores.sort((a, b) => a.file.localeCompare(b.file));
  return {
    scores,
    failing: scores.filter(({ score }) => score < threshold),
  };
}

/** @param {number} score */
const format = (score) => (Number.isNaN(score) ? 'n/a' : score.toFixed(2));

/**
 * @param {{ scores: FileScore[]; failing: FileScore[] }} result
 * @param {number} threshold
 */
export function formatScores({ scores, failing }, threshold) {
  return scores.map(({ file, score }) => {
    const verdict = failing.some((entry) => entry.file === file)
      ? 'FAIL'
      : 'PASS';
    return `${verdict}  ${file}  mutation score ${format(score)}  (break under ${String(threshold)})`;
  });
}

/** @type {(text: string) => { thresholds: { break: number } }} */
const parseConfig = JSON.parse;
/** @type {(text: string) => Report} */
const parseReport = JSON.parse;

/** @returns {number} */
function readBreak() {
  const text = readFileSync(path.join(root, 'stryker.config.json'), 'utf8');
  return parseConfig(text).thresholds.break;
}

function main() {
  const reportFile = path.join(root, 'evidence/mutation/mutation.json');
  // A stale report from an earlier run must never be scored as this run's.
  rmSync(reportFile, { force: true });
  const run = spawnSync('npx', ['stryker', 'run', ...process.argv.slice(2)], {
    cwd: root,
    stdio: 'inherit',
  });
  const threshold = readBreak();
  if (!existsSync(reportFile)) {
    console.error('Stryker wrote no JSON report: nothing to score.');
    process.exit(1);
  }
  const report = parseReport(readFileSync(reportFile, 'utf8'));
  const result = scoreFiles(report, threshold);
  console.log('\nmutation score per file');
  for (const line of formatScores(result, threshold)) console.log(line);
  process.exit(run.status !== 0 || result.failing.length > 0 ? 1 : 0);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
