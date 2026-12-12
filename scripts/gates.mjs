import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

/**
 * `setup` is a space separated list of the tools CI installs: playwright, gitleaks, ffmpeg.
 * @typedef {{ name: string; script: string; setup?: string }} Gate
 */

/** @type {readonly Gate[]} */
export const GATES = [
  { name: 'lint', script: 'lint' },
  { name: 'format', script: 'format:check' },
  { name: 'typecheck', script: 'typecheck' },
  { name: 'check-the-checks', script: 'check:checks' },
  { name: 'build', script: 'build' },
  { name: 'media', script: 'media:check', setup: 'ffmpeg' },
  { name: 'test', script: 'test', setup: 'playwright ffmpeg' },
  { name: 'secret-scan', script: 'secret-scan', setup: 'gitleaks' },
];

/**
 * @param {readonly Gate[]} gates
 * @returns {string}
 */
export function matrixJson(gates) {
  return JSON.stringify({ include: gates });
}

const entry = process.argv[1];
if (
  entry !== undefined &&
  path.resolve(entry) === fileURLToPath(import.meta.url) &&
  process.argv[2] === 'matrix'
) {
  console.log(matrixJson(GATES));
}
