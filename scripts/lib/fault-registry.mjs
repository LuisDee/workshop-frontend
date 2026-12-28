import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadRegistry } from './registry.mjs';

const faultsDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'faults',
);
export const CHECK_FAULTS_DIR = path.join(faultsDir, 'checks');
export const GATE_FAULTS_DIR = path.join(faultsDir, 'gates');
export const PHONE_FAULTS_DIR = path.join(faultsDir, 'phones');

/**
 * @typedef {{ from: string; to: string }} Edit
 * @typedef {{ file: string } & (
 *   | { content: string; edit?: undefined }
 *   | { content?: undefined; edit: Edit }
 * )} Change
 * @typedef {{ kind: 'mutation'; name: string; changes: Change[]; expect: string; healthy: string }} MutationFault
 * @typedef {{ kind: 'command'; name: string; file: string; edit: Edit; command: string }} CommandFault
 * @typedef {{ kind: 'sync'; name: string; file: string; content: string; says: string }} SyncFault
 * @typedef {{ kind: 'type'; name: string; file: string; content: string; code: string }} TypeFault
 * @typedef {{ kind: 'format'; name: string; file: string; content: string }} FormatFault
 * @typedef {{ kind: 'lint'; name: string; file: string; content: string; rules: string[]; append?: true }} LintFault
 * @typedef {{ kind: 'rule'; name: string; file: string; rules: string[]; says?: string } & (
 *   | { content: string; edit?: undefined }
 *   | { content?: undefined; edit: Edit }
 * )} RuleFault
 * @typedef {{ kind: 'script'; name: string; script: string; args: string[]; message?: string; env?: Record<string, string>; exit: number; says?: string }} ScriptFault
 * @typedef {{ kind: 'hook'; name: string; message: string; exit: number }} HookFault
 * @typedef {{ kind: 'playwright'; name: string; changes: Change[]; spec: string; project: string; grep: string; fails: string[] }} PlaywrightFault
 * @typedef {{ kind: 'affected'; name: string; gate: string; file: string } & (
 *   | { content: string; edit?: undefined }
 *   | { content?: undefined; edit: Edit }
 * )} AffectedFault
 * @typedef {MutationFault | PlaywrightFault | CommandFault | SyncFault | TypeFault | FormatFault | LintFault | RuleFault | AffectedFault | ScriptFault | HookFault} CheckFault
 * @typedef {{ name: string; command: string; env?: Record<string, string>; git?: boolean; solo?: true; shards?: number; clean?: (dir: string) => Promise<void> } & (
 *   | { file: string; content: string; edit?: undefined; seed?: undefined }
 *   | { file: string; content?: undefined; edit: Edit; seed?: undefined }
 *   | { file?: undefined; content?: undefined; edit?: undefined; seed: (dir: string) => Promise<void> }
 * )} GateFault
 */

/** @typedef {'string' | 'number' | 'strings' | 'edit' | 'changes'} FieldType */

/**
 * @type {Record<CheckFault['kind'], Record<string, FieldType>>}
 */
const KINDS = {
  mutation: { changes: 'changes', expect: 'string', healthy: 'string' },
  playwright: {
    changes: 'changes',
    spec: 'string',
    project: 'string',
    grep: 'string',
    fails: 'strings',
  },
  command: { file: 'string', edit: 'edit', command: 'string' },
  sync: { file: 'string', content: 'string', says: 'string' },
  type: { file: 'string', content: 'string', code: 'string' },
  format: { file: 'string', content: 'string' },
  lint: { file: 'string', content: 'string', rules: 'strings' },
  rule: { file: 'string', rules: 'strings' },
  affected: { gate: 'string', file: 'string' },
  script: { script: 'string', args: 'strings', exit: 'number' },
  hook: { message: 'string', exit: 'number' },
};

/**
 * @param {unknown} change
 * @returns {boolean}
 */
function isChange(change) {
  if (typeof change !== 'object' || change === null) return false;
  const fields = /** @type {Record<string, unknown>} */ (change);
  const given = ['content', 'edit'].filter((key) => fields[key] !== undefined);
  return (
    hasType(fields.file, 'string') &&
    given.length === 1 &&
    (fields.content === undefined || typeof fields.content === 'string') &&
    (fields.edit === undefined || hasType(fields.edit, 'edit'))
  );
}

/**
 * @param {unknown} value
 * @param {FieldType} type
 * @returns {boolean}
 */
function hasType(value, type) {
  if (type === 'string') return typeof value === 'string' && value !== '';
  if (type === 'number') return typeof value === 'number';
  if (type === 'strings') {
    return (
      Array.isArray(value) &&
      value.every((item) => typeof item === 'string' && item !== '')
    );
  }
  if (type === 'changes') {
    return (
      Array.isArray(value) &&
      value.length > 0 &&
      value.every((change) => isChange(change))
    );
  }
  const edit = /** @type {Partial<Edit> | null} */ (value);
  return (
    typeof edit === 'object' &&
    edit !== null &&
    typeof edit.from === 'string' &&
    edit.from !== '' &&
    typeof edit.to === 'string'
  );
}

/**
 * @param {Record<string, unknown>} fault
 * @param {string[]} oneOf
 */
function needOne(fault, oneOf) {
  const present = oneOf.filter((field) => fault[field] !== undefined);
  if (present.length !== 1) {
    throw new Error(`needs exactly one of ${oneOf.join(', ')}`);
  }
}

/**
 * @param {unknown} entry
 * @returns {asserts entry is CheckFault}
 */
export function checkCheckFault(entry) {
  if (typeof entry !== 'object' || entry === null) {
    throw new Error('the default export is not an object');
  }
  const fault = /** @type {Record<string, unknown>} */ (entry);
  if (typeof fault.name !== 'string' || fault.name === '') {
    throw new Error('it has no name');
  }
  const kind = fault.kind;
  if (typeof kind !== 'string' || !Object.hasOwn(KINDS, kind)) {
    throw new Error(
      `kind ${String(kind)} is not one of ${Object.keys(KINDS).join(', ')}`,
    );
  }
  const fields = KINDS[/** @type {CheckFault['kind']} */ (kind)];
  for (const [field, type] of Object.entries(fields)) {
    if (!hasType(fault[field], type)) {
      throw new Error(`a ${kind} fault needs ${field} (${type})`);
    }
  }
  if (kind === 'rule' || kind === 'affected') {
    needOne(fault, ['content', 'edit']);
    if (fault.content !== undefined && typeof fault.content !== 'string') {
      throw new Error(`a ${kind} fault needs content as a string`);
    }
    if (fault.edit !== undefined && !hasType(fault.edit, 'edit')) {
      throw new Error(`a ${kind} fault needs edit as { from, to }`);
    }
  }
}

/**
 * @param {unknown} entry
 * @returns {asserts entry is GateFault}
 */
export function checkGateFault(entry) {
  if (typeof entry !== 'object' || entry === null) {
    throw new Error('the default export is not an object');
  }
  const fault = /** @type {Record<string, unknown>} */ (entry);
  for (const field of ['name', 'command']) {
    if (!hasType(fault[field], 'string')) throw new Error(`it has no ${field}`);
  }
  if (fault.solo !== undefined && fault.solo !== true) {
    throw new Error('solo is true or absent');
  }
  if (
    fault.shards !== undefined &&
    !(Number.isInteger(fault.shards) && Number(fault.shards) >= 2)
  ) {
    throw new Error('shards is an integer of 2 or more, or absent');
  }
  if (fault.seed !== undefined) {
    if (typeof fault.seed !== 'function') {
      throw new Error('seed is not a function');
    }
    if (fault.file !== undefined) {
      throw new Error('a fault with seed has no file');
    }
    return;
  }
  if (!hasType(fault.file, 'string')) {
    throw new Error('it needs a seed function or a file');
  }
  needOne(fault, ['content', 'edit']);
  if (fault.edit !== undefined && !hasType(fault.edit, 'edit')) {
    throw new Error('edit is not { from, to }');
  }
}

/** @param {string} [dir] */
export const loadCheckFaults = (dir = CHECK_FAULTS_DIR) =>
  /** @type {Promise<CheckFault[]>} */ (
    loadRegistry(dir, { label: 'check fault', check: checkCheckFault })
  );

/** @param {string} [dir] */
export const loadGateFaults = (dir = GATE_FAULTS_DIR) =>
  /** @type {Promise<GateFault[]>} */ (
    loadRegistry(dir, { label: 'gate fault', check: checkGateFault })
  );

/** @param {string} [dir] */
export const loadPhoneFaults = (dir = PHONE_FAULTS_DIR) =>
  /** @type {Promise<GateFault[]>} */ (
    loadRegistry(dir, { label: 'phone fault', check: checkGateFault })
  );
