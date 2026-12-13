import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/**
 * @typedef {import('./gates.mjs').Gate} Gate
 * @typedef {import('./lib/affected.mjs').Selection} Selection
 * @typedef {{ name: string; status: 'PASS' | 'FAIL' | 'SKIP'; exit: number; seconds: number; startedAt: string; endedAt: string; reason?: string }} GateRow
 * @typedef {(gate: Gate, cwd: string) => number} Runner
 */

/** @type {Runner} */
export function npmRunner(gate, cwd) {
  const result = spawnSync('npm', ['run', gate.script], {
    cwd,
    stdio: 'inherit',
  });
  return result.status ?? 1;
}

/**
 * @param {readonly Gate[]} gates
 * @param {{ cwd: string; runner?: Runner; selection?: readonly Selection[] }} options
 * @returns {{ ok: boolean; rows: GateRow[] }}
 */
export function runGates(gates, { cwd, runner = npmRunner, selection }) {
  /** @type {GateRow[]} */
  const rows = [];
  for (const gate of gates) {
    const startedAt = new Date().toISOString();
    const chosen = selection?.find((entry) => entry.gate === gate);
    if (chosen !== undefined && !chosen.run) {
      rows.push({
        name: gate.name,
        status: 'SKIP',
        exit: 0,
        seconds: 0,
        startedAt,
        endedAt: startedAt,
        reason: chosen.reason,
      });
      continue;
    }
    const start = performance.now();
    const exit = runner(gate, cwd);
    const seconds = Math.round(((performance.now() - start) / 1000) * 10) / 10;
    rows.push({
      name: gate.name,
      status: exit === 0 ? 'PASS' : 'FAIL',
      exit,
      seconds,
      startedAt,
      endedAt: new Date().toISOString(),
    });
  }
  return { ok: rows.every((row) => row.status !== 'FAIL'), rows };
}

/** @param {GateRow} row */
export function formatRow(row) {
  if (row.status === 'SKIP') return `SKIP  ${row.name}  ${row.reason ?? ''}`;
  return `${row.status}  ${row.name}  ${row.seconds.toFixed(1)}s`;
}

/**
 * @param {{ ok: boolean; rows: GateRow[] }} result
 * @param {string} file
 */
export function writeEvidence(result, file) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(result, null, 2)}\n`);
}
