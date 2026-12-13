import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RUNS, playwrightTestCount, shardCount } from './lib/flake.mjs';

const E2E_DIR = 'tests/e2e';
const REPORT_NAME = /^shard-(\d+)-of-(\d+)\.json$/;

/**
 * @typedef {{ status?: string }} ReportResult
 * @typedef {{
 *   projectName: string,
 *   status: 'expected' | 'unexpected' | 'flaky' | 'skipped',
 *   results: ReportResult[],
 *   annotations?: { type: string, description?: string }[],
 * }} ReportTest
 * @typedef {{ title: string, file: string, tests: ReportTest[] }} ReportSpec
 * @typedef {{ title?: string, file?: string, specs?: ReportSpec[], suites?: ReportSuite[] }} ReportSuite
 * @typedef {{
 *   stats: {
 *     duration: number,
 *     expected: number,
 *     unexpected: number,
 *     flaky: number,
 *     skipped: number,
 *   },
 *   suites: ReportSuite[],
 * }} Report
 * @typedef {{ project: string, file: string, title: string, repeat: number }} FailedTest
 * @typedef {{ reason: string, title: string }} SkippedTest
 * @typedef {{
 *   shard: string,
 *   run: number,
 *   passed: number,
 *   failed: number,
 *   flaky: number,
 *   skipped: number,
 *   minutes: number,
 *   failures: FailedTest[],
 *   skips: SkippedTest[],
 * }} ShardRow
 * @typedef {{ markdown: string, ok: boolean }} Summary
 */

/** @type {(text: string) => Report} */
const parseReport = JSON.parse;

/** @returns {number} */
export function expectedTests() {
  return playwrightTestCount([E2E_DIR]) * RUNS;
}

/** @returns {{ include: { shard: string }[] }} */
export function planMatrix() {
  const count = shardCount(expectedTests());
  return {
    include: Array.from({ length: count }, (_, at) => ({
      shard: `${String(at + 1)}/${String(count)}`,
    })),
  };
}

/**
 * @param {ReportSuite} suite
 * @param {Map<string, number>} seen
 * @returns {FailedTest[]}
 */
function failuresOf(suite, seen) {
  const failed = [];
  for (const spec of suite.specs ?? []) {
    for (const test of spec.tests) {
      const key = `${test.projectName}\0${spec.file}\0${spec.title}`;
      const repeat = seen.get(key) ?? 0;
      seen.set(key, repeat + 1);
      if (test.status === 'unexpected') {
        failed.push({
          project: test.projectName,
          file: spec.file,
          title: spec.title,
          repeat: repeat + 1,
        });
      }
    }
  }
  for (const child of suite.suites ?? [])
    failed.push(...failuresOf(child, seen));
  return failed;
}

/**
 * @param {ReportSuite} suite
 * @returns {SkippedTest[]}
 */
function skipsOf(suite) {
  const skipped = [];
  for (const spec of suite.specs ?? []) {
    for (const test of spec.tests) {
      if (test.status !== 'skipped') continue;
      const reason = (test.annotations ?? []).find(
        (annotation) => annotation.type === 'skip',
      )?.description;
      skipped.push({
        reason: reason ?? '(no reason given)',
        title: spec.title,
      });
    }
  }
  for (const child of suite.suites ?? []) skipped.push(...skipsOf(child));
  return skipped;
}

/**
 * @param {string} shard
 * @param {Report} report
 * @returns {ShardRow}
 */
function rowOf(shard, report) {
  const { expected, unexpected, flaky, skipped, duration } = report.stats;
  /** @type {Map<string, number>} */
  const seen = new Map();
  return {
    shard,
    run: expected + unexpected + flaky + skipped,
    passed: expected,
    failed: unexpected,
    flaky,
    skipped,
    minutes: duration / 60_000,
    failures: report.suites.flatMap((suite) => failuresOf(suite, seen)),
    skips: report.suites.flatMap((suite) => skipsOf(suite)),
  };
}

/**
 * @param {(string | number)[]} cells
 * @returns {string}
 */
function tableRow(cells) {
  return `| ${cells.map(String).join(' | ')} |`;
}

/**
 * @param {string} dir
 * @param {number | null} expectedTotal
 * @returns {Summary}
 */
export function summarize(dir, expectedTotal) {
  /** @type {Map<number, ShardRow>} */
  const rows = new Map();
  let total = 0;
  for (const name of readdirSync(dir).sort()) {
    const match = REPORT_NAME.exec(name);
    if (match === null) continue;
    const [, index = '', of = ''] = match;
    const shard = `${index}/${of}`;
    total = Math.max(total, Number(of));
    rows.set(
      Number(index),
      rowOf(shard, parseReport(readFileSync(path.join(dir, name), 'utf8'))),
    );
  }
  /** @type {ShardRow[]} */
  const found = [...rows.entries()]
    .sort(([a], [b]) => a - b)
    .map(([, row]) => row);
  const missing = Array.from({ length: total }, (_, at) => at + 1)
    .filter((index) => !rows.has(index))
    .map((index) => `${String(index)}/${String(total)}`);
  const sum = (/** @type {(row: ShardRow) => number} */ pick) =>
    found.reduce((acc, row) => acc + pick(row), 0);
  const run = sum((row) => row.run);
  const failed = sum((row) => row.failed);
  const flaky = sum((row) => row.flaky);
  const skipped = sum((row) => row.skipped);
  const wrongCount = expectedTotal !== null && run !== expectedTotal;
  const ok =
    found.length > 0 &&
    missing.length === 0 &&
    failed === 0 &&
    flaky === 0 &&
    !wrongCount;

  const lines = [
    '| shard | tests run | passed | failed | flaky | skipped | minutes |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: |',
    ...found.map((row) =>
      tableRow([
        row.shard,
        row.run,
        row.passed,
        row.failed,
        row.flaky,
        row.skipped,
        row.minutes.toFixed(1),
      ]),
    ),
    tableRow([
      '**total**',
      run,
      sum((row) => row.passed),
      failed,
      flaky,
      skipped,
      sum((row) => row.minutes).toFixed(1),
    ]),
  ];
  if (found.length === 0) lines.push('', 'No shard reports found.');
  if (missing.length > 0) {
    lines.push('', `Missing shard reports: ${missing.join(', ')}`);
  }
  if (wrongCount) {
    lines.push(
      '',
      `Expected ${String(expectedTotal)} tests across shards, got ${String(run)}.`,
    );
  }
  const failures = found.flatMap((row) => row.failures);
  if (failures.length > 0) {
    lines.push('', '### Failed tests', '');
    for (const failure of failures) {
      lines.push(
        `- ${failure.project} | ${failure.file} | ${failure.title} | repeat ${String(failure.repeat)}`,
      );
    }
  }
  /** @type {Map<string, { count: number, titles: Set<string> }>} */
  const byReason = new Map();
  for (const { reason, title } of found.flatMap((row) => row.skips)) {
    const entry = byReason.get(reason) ?? { count: 0, titles: new Set() };
    entry.count += 1;
    entry.titles.add(title);
    byReason.set(reason, entry);
  }
  if (byReason.size > 0) {
    lines.push('', '### Skipped by design', '');
    for (const [reason, { count, titles }] of [...byReason].sort(([a], [b]) =>
      a.localeCompare(b),
    )) {
      lines.push(
        `- ${reason} | ${String(count)} skipped | ${String(titles.size)} test titles`,
      );
    }
  }
  return { markdown: `${lines.join('\n')}\n`, ok };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, dir, ...flags] = process.argv.slice(2);
  if (command === 'matrix') {
    console.log(JSON.stringify(planMatrix()));
  } else if (command === 'expected') {
    console.log(String(expectedTests()));
  } else if (command === 'summary' && dir !== undefined) {
    const at = flags.indexOf('--expected');
    const value = at === -1 ? null : Number(flags[at + 1]);
    if (value !== null && !Number.isInteger(value)) {
      console.error('--expected needs a whole number');
      process.exit(2);
    }
    const { markdown, ok } = summarize(dir, value);
    process.stdout.write(markdown);
    process.exit(ok ? 0 : 1);
  } else {
    console.error(
      'usage: flake-audit.mjs matrix | expected | summary <dir> [--expected N]',
    );
    process.exit(2);
  }
}
