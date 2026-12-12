import { spawn, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { chromeFlags, chromePath } from './lighthouse.mjs';

/**
 * Measure how much the Lighthouse numbers move between separate runs of the
 * built page, and how often the gate (median of `numberOfRuns` runs against a
 * budget) would fail a clean pull request by chance.
 *
 *   node scripts/lighthouse-variance.mjs [--runs 30] [--port 4398]
 *   node scripts/lighthouse-variance.mjs --from evidence/lighthouse/runs.json
 *
 * The second form skips collection and re-prints the table, with the budgets
 * now in lighthouserc.json.
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(root, 'evidence', 'lighthouse', 'runs.json');
const RESAMPLES = 10_000;

/** @typedef {{ lcp: number; cls: number; tbt: number; scriptBytes: number }} Run */
/** @typedef {keyof Run} Metric */

/** @type {{ metric: Metric; assertion: string; label: string }[]} */
export const METRICS = [
  { metric: 'lcp', assertion: 'largest-contentful-paint', label: 'LCP ms' },
  { metric: 'cls', assertion: 'cumulative-layout-shift', label: 'CLS' },
  { metric: 'tbt', assertion: 'total-blocking-time', label: 'TBT ms' },
  {
    metric: 'scriptBytes',
    assertion: 'resource-summary:script:size',
    label: 'script bytes',
  },
];

/** @param {readonly number[]} values */
export function sorted(values) {
  return [...values].sort((a, b) => a - b);
}

/** Median, with the mean of the middle two for an even count. */
/** @param {readonly number[]} values */
export function median(values) {
  const s = sorted(values);
  const mid = Math.floor(s.length / 2);
  const low = s[mid - 1] ?? 0;
  const high = s[mid] ?? 0;
  return s.length % 2 === 1 ? high : (low + high) / 2;
}

/**
 * Nearest-rank percentile: the smallest value with at least p of the sample at
 * or below it.
 *
 * @param {readonly number[]} values
 * @param {number} p between 0 and 1
 */
export function percentile(values, p) {
  const s = sorted(values);
  return s[Math.max(0, Math.ceil(p * s.length) - 1)] ?? 0;
}

/** @param {number} seed */
function random(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * How often the median of `size` runs, drawn with replacement from the
 * measured runs, is above the budget.
 *
 * @param {readonly number[]} values
 * @param {number} budget
 * @param {number} size
 * @param {number} resamples
 */
export function bootstrapExceedRate(values, budget, size, resamples) {
  const next = random(20260101);
  let over = 0;
  for (let i = 0; i < resamples; i += 1) {
    const draw = Array.from(
      { length: size },
      () => values[Math.floor(next() * values.length)] ?? 0,
    );
    if (median(draw) > budget) over += 1;
  }
  return over / resamples;
}

/**
 * @typedef {{ numericValue: number }} Numeric
 * @typedef {{ resourceType: string; size?: number; transferSize?: number }} ResourceItem
 * @typedef {{
 *   audits: Record<string, Numeric> & {
 *     'resource-summary': { details: { items: ResourceItem[] } };
 *   };
 * }} Report
 * @typedef {{
 *   ci: {
 *     collect: { numberOfRuns: number };
 *     assert: {
 *       assertions: Record<string, [string, { maxNumericValue: number }]>;
 *     };
 *   };
 * }} Config
 */

/** @type {(text: string) => Report} */
const parseReport = JSON.parse;
/** @type {(text: string) => Config} */
const parseConfig = JSON.parse;
/** @type {(text: string) => Run[]} */
const parseRuns = JSON.parse;

/**
 * @param {Report} lhr
 * @returns {Run}
 */
function toRun({ audits }) {
  const script = audits['resource-summary'].details.items.find(
    (item) => item.resourceType === 'script',
  );
  return {
    lcp: audits['largest-contentful-paint']?.numericValue ?? 0,
    cls: audits['cumulative-layout-shift']?.numericValue ?? 0,
    tbt: audits['total-blocking-time']?.numericValue ?? 0,
    scriptBytes: script?.size ?? script?.transferSize ?? 0,
  };
}

/** @returns {{ numberOfRuns: number; budgets: Partial<Record<Metric, number>> }} */
function readConfig() {
  const { collect, assert } = parseConfig(
    readFileSync(path.join(root, 'lighthouserc.json'), 'utf8'),
  ).ci;
  /** @type {Partial<Record<Metric, number>>} */
  const budgets = {};
  for (const { metric, assertion } of METRICS) {
    const value = assert.assertions[assertion]?.[1].maxNumericValue;
    if (value !== undefined) budgets[metric] = value;
  }
  return { numberOfRuns: collect.numberOfRuns, budgets };
}

/** @param {number} port */
async function startPreview(port) {
  const build = spawnSync('npm', ['run', 'build'], {
    cwd: root,
    stdio: 'inherit',
  });
  if (build.status !== 0) throw new Error('build failed');
  const server = spawn(
    'npm',
    ['run', 'preview', '--', '--port', String(port), '--ignore-lock'],
    { cwd: root, stdio: ['ignore', 'pipe', 'inherit'], detached: true },
  );
  await new Promise((resolve, reject) => {
    server.stdout.on('data', (chunk) => {
      if (String(chunk).includes(`localhost:${String(port)}`)) {
        resolve(null);
      }
    });
    server.on('exit', () => {
      reject(new Error('preview exited'));
    });
  });
  return server;
}

/**
 * @param {number} count
 * @param {number} port
 * @returns {Promise<Run[]>}
 */
async function collect(count, port) {
  const server = await startPreview(port);
  const dir = path.join(root, '.lighthouseci');
  /** @type {Run[]} */
  const runs = [];
  try {
    for (let i = 1; i <= count; i += 1) {
      rmSync(dir, { recursive: true, force: true });
      const result = spawnSync(
        'npx',
        [
          'lhci',
          'collect',
          '--no-lighthouserc',
          `--url=http://localhost:${String(port)}/`,
          '--numberOfRuns=1',
          `--settings.chromeFlags=${chromeFlags(process.env.CI !== undefined)}`,
        ],
        {
          cwd: root,
          stdio: 'ignore',
          env: { ...process.env, CHROME_PATH: chromePath() },
        },
      );
      const file = existsSync(dir)
        ? readdirSync(dir).find((name) => /^lhr-.*\.json$/.test(name))
        : undefined;
      if (result.status !== 0 || file === undefined) {
        throw new Error(`run ${String(i)} produced no report`);
      }
      runs.push(toRun(parseReport(readFileSync(path.join(dir, file), 'utf8'))));
      console.log(`run ${String(i)}/${String(count)}`, runs.at(-1));
    }
  } finally {
    if (server.pid !== undefined) process.kill(-server.pid);
  }
  return runs;
}

/** @param {number} n */
const fmt = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(4));

/**
 * @param {Run[]} runs
 * @param {{ numberOfRuns: number; budgets: Partial<Record<Metric, number>> }} config
 */
function report(runs, { numberOfRuns, budgets }) {
  console.log(
    `\n${String(runs.length)} separate runs, gate = median of ${String(numberOfRuns)}, ${String(RESAMPLES)} bootstrap resamples`,
  );
  for (const { metric, label } of METRICS) {
    const values = runs.map((run) => run[metric]);
    const budget = budgets[metric];
    const rate =
      budget === undefined
        ? ''
        : `  budget ${fmt(budget)}  median-of-${String(numberOfRuns)} exceeds it ${(
            bootstrapExceedRate(values, budget, numberOfRuns, RESAMPLES) * 100
          ).toFixed(2)}% of the time`;
    console.log(
      `${label.padEnd(13)} min ${fmt(Math.min(...values))}  median ${fmt(median(values))}  p95 ${fmt(percentile(values, 0.95))}  max ${fmt(Math.max(...values))}${rate}`,
    );
  }
}

const entry = process.argv[1];
if (
  entry !== undefined &&
  path.resolve(entry) === fileURLToPath(import.meta.url)
) {
  const { values } = (await import('node:util')).parseArgs({
    options: {
      runs: { type: 'string', default: '30' },
      port: { type: 'string', default: '4398' },
      from: { type: 'string' },
    },
  });
  const config = readConfig();
  /** @type {Run[]} */
  let runs;
  if (values.from === undefined) {
    runs = await collect(Number(values.runs), Number(values.port));
    mkdirSync(path.dirname(OUT), { recursive: true });
    writeFileSync(OUT, `${JSON.stringify(runs, null, 2)}\n`);
  } else {
    runs = parseRuns(readFileSync(values.from, 'utf8'));
  }
  report(runs, config);
}
