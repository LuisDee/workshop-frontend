import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import {
  VARIANTS,
  makeVariantSrc,
  removeVariantSrc,
} from '../formal/availability/variants.mjs';
import {
  tlc as runTlc,
  tlcTools,
  violatedInvariants,
  vitestRun,
} from './lib/formal-run.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const folder = path.join(root, 'formal', 'availability');
const quick = process.argv.includes('--quick');

/** @type {Record<string, string>} */
const INVARIANT = {
  S1: 'S1_SoldOutIsTrue',
  S2: 'S2_CountIsKnown',
  S3: 'S3_PriceNotLower',
};

const FINDINGS = [
  { id: 'F1', cfg: 'f1-description', model: 'S3', test: 'F1 reproduces' },
];

const CAPACITY_EDITS = [
  { cfg: 'capacity-raised', label: 'capacity raised' },
  { cfg: 'capacity-lowered', label: 'capacity lowered' },
];

const tools = tlcTools();
const scratch = mkdtempSync(path.join(os.tmpdir(), 'formal-availability-'));

/** @param {string} name */
const tlc = (name) =>
  runTlc(tools, { scratch, folder, spec: 'Availability.tla', name });

/** @param {string | undefined} sourceDir */
const harness = (sourceDir) =>
  vitestRun({
    root,
    scratch,
    config: 'formal/availability/vitest.config.ts',
    env: sourceDir ? { AVAIL_SRC: sourceDir } : {},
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
  const states = /(\d+) distinct states found/.exec(real.output)?.[1];
  check(
    'model, real order',
    real.status === 0 && real.output.includes('No error has been found'),
    `passes, ${states ?? '?'} states`,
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
  for (const edit of CAPACITY_EDITS) {
    const result = await tlc(edit.cfg);
    check(
      `model, ${edit.label}`,
      result.status === 0 && result.output.includes('No error has been found'),
      `passes S1 S2 S3 with the owner editing capacity`,
    );
  }
  for (const finding of FINDINGS) {
    const result = await tlc(finding.cfg);
    const want = INVARIANT[finding.model];
    const broken = violatedInvariants(result.output);
    check(
      `model, finding ${finding.id}`,
      broken === want,
      broken === want
        ? `still reproduces, breaks ${want}`
        : `breaks ${broken || 'nothing'}; expected ${want ?? 'unknown'}. The finding no longer reproduces: update formal/availability/README.md`,
    );
  }

  const code = await harness(undefined);
  const properties = code.failed.filter((t) => !t.endsWith(' reproduces'));
  const codePasses = properties.length === 0;
  if (!codePasses) process.stdout.write(`${code.output}\n`);
  check(
    'real code, real order',
    codePasses,
    codePasses
      ? 'passes S1 S2 S3, with capacity raised and lowered'
      : `fails ${properties.join(',')}`,
  );
  for (const finding of FINDINGS) {
    const reproduces = code.passed.includes(finding.test);
    check(
      `real code, finding ${finding.id}`,
      reproduces,
      reproduces
        ? 'still reproduces'
        : 'no longer reproduces: update formal/availability/README.md and the verify-availability skill',
    );
  }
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
    `${ok ? 'ok  ' : 'FAIL'}  ${name.padEnd(34)} ${detail}\n`,
  );
}
const bad = rows.filter((r) => !r.ok).length;
process.stdout.write(
  bad === 0
    ? '\nformal:availability ok\n'
    : `\nformal:availability FAILED (${String(bad)}). Read each model failure with /statechart.\n`,
);
process.exit(bad === 0 ? 0 : 1);
