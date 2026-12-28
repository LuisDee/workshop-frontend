import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import {
  VARIANTS,
  makeVariantSrc,
  removeVariantSrc,
} from '../formal/sync-planner/variants.mjs';
import {
  tlc as runTlc,
  tlcTools,
  violatedInvariants,
  vitestRun,
} from './lib/formal-run.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const folder = path.join(root, 'formal', 'sync-planner');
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

const tools = tlcTools();
const scratch = mkdtempSync(path.join(os.tmpdir(), 'formal-sync-'));

/** @param {string} name */
const tlc = (name) =>
  runTlc(tools, { scratch, folder, spec: 'SyncPlanner.tla', name });

/** @param {string} name */
const fence = (name) =>
  runTlc(tools, { scratch, folder, spec: 'Fence.tla', name });

/** @param {string | undefined} sourceDir */
const harness = (sourceDir) =>
  vitestRun({
    root,
    scratch,
    config: 'formal/sync-planner/vitest.config.ts',
    env: sourceDir ? { SYNC_SRC: sourceDir } : {},
    label: path.basename(sourceDir ?? 'real'),
  });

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
    const broken = violatedInvariants(result.output);
    check(
      `model, ${variant.id}`,
      broken === want,
      `breaks ${broken || 'nothing'}, expected ${want ?? 'unknown'}`,
    );
  }

  for (const name of ['capped', 'capped-race']) {
    const result = await tlc(name);
    check(
      `model, ${name}`,
      result.status === 0 && result.output.includes('No error has been found'),
      result.status === 0 ? 'passes' : result.output.slice(-1000),
    );
  }
  const race = await tlc('race');
  check(
    'model, sale during run',
    race.status === 0 && race.output.includes('No error has been found'),
    'passes with one sale in flight',
  );

  const unobserved = await tlc('race-no-reobserve');
  const unobservedBroken = violatedInvariants(unobserved.output);
  check(
    'model, no re-observe',
    unobservedBroken === 'P4_ShareHolds',
    `a sale between observe and the lowering write breaks ${unobservedBroken || 'nothing'} when the plan is not read again, expected P4_ShareHolds`,
  );

  const race2 = await tlc('race2');
  check(
    'model, two runs',
    race2.status === 0 && race2.output.includes('No error has been found'),
    'passes with two runs and one sale in flight',
  );
  for (const { id, want } of [
    { id: 'race2-no-stamp', want: 'Q2_NoEarlyOpenAfterLate' },
    { id: 'race2-no-final-check', want: 'Q1_PoolAtQuiescence' },
  ]) {
    const result = await tlc(id);
    const broken = violatedInvariants(result.output);
    check(
      `model, ${id}`,
      broken === want,
      `breaks ${broken || 'nothing'}, expected ${want}`,
    );
  }

  const fenced = await fence('fence');
  check(
    'model, fenced worker',
    fenced.status === 0 && fenced.output.includes('No error has been found'),
    'passes F1 to F3 with a laptop run, a deploy and stale Worker runs',
  );
  for (const { id, want } of [
    { id: 'fence-no-check', want: 'F1_StopsOnMismatch' },
    { id: 'fence-no-stamp-first', want: 'F2_FileTwoWins' },
    { id: 'fence-old-worker', want: 'F3_ClockOnly' },
  ]) {
    const result = await fence(id);
    const broken = violatedInvariants(result.output);
    check(
      `model, ${id}`,
      broken === want,
      `breaks ${broken || 'nothing'}, expected ${want}`,
    );
  }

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
