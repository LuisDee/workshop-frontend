import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import {
  VARIANTS,
  makeVariantSrc,
  removeVariantSrc,
} from '../formal/sync-planner/variants.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const folder = path.join(root, 'formal', 'sync-planner');
const environment = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !name.startsWith('STRIPE_')),
);
const quick = process.argv.includes('--quick');

/** @type {Record<string, string>} */
const INVARIANT = {
  P1: 'P1_Converges',
  P2a: 'P2a_NoDoubleBuyWindow',
  P2b: 'P2b_NoStrandedLink',
  P3: 'P3_PinnedAccountOnly',
  P4: 'P4_ShareHolds',
  P5: 'P5_EarlyDeadAfterCutoff',
};

/**
 * @param {string} command
 * @param {string[]} args
 * @param {import('node:child_process').SpawnOptions} options
 * @returns {Promise<{ status: number | null, output: string }>}
 */
function run(command, args, options) {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      ...options,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    /** @param {Buffer} chunk */
    const collect = (chunk) => {
      output += chunk.toString();
    };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    child.on('close', (status) => {
      resolve({ status, output });
    });
  });
}

/** @param {string[]} args */
function mise(...args) {
  try {
    return execFileSync('mise', args, { encoding: 'utf8' }).trim();
  } catch {
    throw new Error(
      `mise could not resolve "${args.join(' ')}". Install with: mise use -g java@temurin-25 http:tla2tools`,
    );
  }
}

const java = path.join(mise('where', 'java'), 'bin', 'java');
const jar = path.join(mise('where', 'http:tla2tools'), 'tla2tools.jar');
const scratch = mkdtempSync(path.join(os.tmpdir(), 'formal-sync-'));

/** @param {string} name */
async function tlc(name) {
  const meta = mkdtempSync(path.join(scratch, 'meta-'));
  return run(
    java,
    [
      '-cp',
      jar,
      'tlc2.TLC',
      '-workers',
      'auto',
      '-metadir',
      meta,
      '-config',
      `${name}.cfg`,
      'SyncPlanner.tla',
    ],
    { cwd: folder },
  );
}

/** @typedef {{ testResults: { assertionResults: { status: string, title: string }[] }[] }} Report */

/** @param {string | undefined} sourceDir */
async function harness(sourceDir) {
  const report = path.join(
    scratch,
    `vitest-${path.basename(sourceDir ?? 'real')}.json`,
  );
  const result = await run(
    path.join(root, 'node_modules', '.bin', 'vitest'),
    [
      'run',
      '-c',
      'formal/sync-planner/vitest.config.ts',
      '--reporter=json',
      `--outputFile=${report}`,
    ],
    {
      cwd: root,
      env: sourceDir ? { ...environment, SYNC_SRC: sourceDir } : environment,
    },
  );
  /** @type {string[]} */
  let failed;
  try {
    /** @type {unknown} */
    const parsed = JSON.parse(readFileSync(report, 'utf8'));
    const json = /** @type {Report} */ (parsed);
    failed = json.testResults
      .flatMap((file) => file.assertionResults)
      .filter((t) => t.status !== 'passed')
      .map((t) => t.title);
  } catch {
    failed = ['harness did not report'];
  }
  return { ...result, failed };
}

/** @type {{ name: string, ok: boolean, detail: string }[]} */
const rows = [];
/**
 * @param {string} name
 * @param {boolean} ok
 * @param {string} detail
 */
const check = (name, ok, detail) => {
  rows.push({ name, ok, detail });
};

try {
  const real = await tlc('real');
  check(
    'model, real order',
    real.status === 0 && real.output.includes('No error has been found'),
    'passes',
  );
  for (const variant of VARIANTS) {
    const result = await tlc(variant.id);
    const want = INVARIANT[variant.model];
    const broken = [...result.output.matchAll(/Invariant (\w+) is violated/g)]
      .map((m) => m[1])
      .join(',');
    check(
      `model, ${variant.id}`,
      broken === want,
      `breaks ${broken || 'nothing'}, expected ${want ?? 'unknown'}`,
    );
  }

  const race = await tlc('race');
  check(
    'model, sale during run',
    race.status === 0 && race.output.includes('No error has been found'),
    'passes with one sale in flight',
  );

  const unobserved = await tlc('race-no-reobserve');
  const unobservedBroken = [
    ...unobserved.output.matchAll(/Invariant (\w+) is violated/g),
  ]
    .map((m) => m[1])
    .join(',');
  check(
    'model, no re-observe',
    unobservedBroken === 'P4_ShareHolds',
    `a sale between observe and the lowering write breaks ${unobservedBroken || 'nothing'} when the plan is not read again, expected P4_ShareHolds`,
  );

  const code = await harness(undefined);
  const codePasses = code.status === 0 && code.failed.length === 0;
  if (!codePasses) process.stdout.write(`${code.output}\n`);
  check(
    'real code, real order',
    codePasses,
    codePasses ? 'passes' : `fails ${code.failed.join(',') || 'to run'}`,
  );
  if (!quick) {
    const patched = VARIANTS.map((variant) => ({
      variant,
      dir: makeVariantSrc(variant),
    }));
    const results = await Promise.all(
      patched.map(async ({ variant, dir }) => ({
        variant,
        result: await harness(dir),
      })),
    );
    for (const { variant, result } of results) {
      const failed = result.failed.join(',');
      check(
        `real code, ${variant.id}`,
        failed === variant.breaks.join(','),
        `breaks ${failed || 'nothing'}, expected ${variant.breaks.join(',')}`,
      );
    }
    for (const { dir } of patched) removeVariantSrc(dir);
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}

for (const { name, ok, detail } of rows) {
  process.stdout.write(
    `${ok ? 'ok  ' : 'FAIL'}  ${name.padEnd(24)} ${detail}\n`,
  );
}
const bad = rows.filter((r) => !r.ok).length;
process.stdout.write(
  bad === 0
    ? '\nformal:sync ok\n'
    : `\nformal:sync FAILED (${String(bad)}). Read each model failure with /statechart.\n`,
);
process.exit(bad === 0 ? 0 : 1);
