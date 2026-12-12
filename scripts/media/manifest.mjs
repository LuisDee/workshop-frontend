import { readFileSync } from 'node:fs';

/**
 * @typedef {{
 *   name: string;
 *   source: string;
 *   sha256: string;
 *   start: number;
 *   length: number;
 * }} Loop
 * @typedef {{ loops: readonly Loop[] }} Manifest
 */

const LOOP_KEYS = ['length', 'name', 'sha256', 'source', 'start'];
const NAME = /^[a-z0-9][a-z0-9-]*$/;
const SHA256 = /^[0-9a-f]{64}$/;

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * @param {Record<string, unknown>} record
 * @param {readonly string[]} allowed
 * @param {string} where
 */
function rejectUnknownKeys(record, allowed, where) {
  const unknown = Object.keys(record).filter((key) => !allowed.includes(key));
  if (unknown.length > 0) {
    throw new Error(`manifest: ${where} has unknown key ${unknown.join(', ')}`);
  }
}

/**
 * @param {unknown} entry
 * @param {number} index
 * @returns {Loop}
 */
function parseLoop(entry, index) {
  const where = `loops[${String(index)}]`;
  if (!isRecord(entry)) throw new Error(`manifest: ${where} is not an object`);
  rejectUnknownKeys(entry, LOOP_KEYS, where);
  const { name, source, sha256, start, length } = entry;
  if (typeof name !== 'string' || !NAME.test(name)) {
    throw new Error(`manifest: ${where}.name must match ${String(NAME)}`);
  }
  if (
    typeof source !== 'string' ||
    source === '' ||
    source === '.' ||
    source === '..' ||
    /[\\/]/.test(source)
  ) {
    throw new Error(`manifest: ${where}.source must be a file name, no path`);
  }
  if (typeof sha256 !== 'string' || !SHA256.test(sha256)) {
    throw new Error(
      `manifest: ${where}.sha256 must be 64 lowercase hex digits`,
    );
  }
  if (typeof start !== 'number' || !Number.isFinite(start) || start < 0) {
    throw new Error(
      `manifest: ${where}.start must be a number of seconds >= 0`,
    );
  }
  if (typeof length !== 'number' || !Number.isFinite(length) || length <= 0) {
    throw new Error(
      `manifest: ${where}.length must be a number of seconds > 0`,
    );
  }
  return { name, source, sha256, start, length };
}

/**
 * Parse once at the boundary. Everything past this call trusts the types.
 * @param {string} text
 * @returns {Manifest}
 */
export function parseManifest(text) {
  /** @type {unknown} */
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('manifest: not valid JSON');
  }
  if (!isRecord(parsed)) throw new Error('manifest: not an object');
  rejectUnknownKeys(parsed, ['loops'], 'the top level');
  if (!Array.isArray(parsed.loops)) {
    throw new Error('manifest: loops must be an array');
  }
  const loops = /** @type {unknown[]} */ (parsed.loops).map(parseLoop);
  const names = new Set();
  for (const loop of loops) {
    if (names.has(loop.name)) {
      throw new Error(`manifest: two loops are named ${loop.name}`);
    }
    names.add(loop.name);
  }
  return { loops };
}

/** @param {string} file */
export function readManifest(file) {
  return parseManifest(readFileSync(file, 'utf8'));
}
