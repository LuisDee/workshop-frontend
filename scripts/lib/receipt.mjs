import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

export const RERUN = 'npm run verify';

/**
 * @typedef {{ name: string; exit: number; seconds: number }} ReceiptGate
 * @typedef {'PASSED' | 'FAILED' | 'INTERRUPTED'} Result
 * @typedef {{
 *   schema: 1;
 *   commit: string;
 *   base: string;
 *   tree: string;
 *   mergedTree: string | null;
 *   gates: ReceiptGate[];
 *   result: Result;
 *   reason?: string;
 *   startedAt: string;
 *   endedAt: string;
 *   digest: string;
 * }} Receipt
 * @typedef {{
 *   commit: string;
 *   base: string;
 *   tree: string;
 *   commitTree: string;
 *   mergedTree: string | null;
 *   conflictFiles: string[];
 *   gates: ReceiptGate[];
 *   interrupted: boolean;
 *   startedAt: string;
 *   endedAt: string;
 * }} Facts
 * @typedef {{ ok: true; tree: string } | { ok: false; files: string[] }} Merged
 * @typedef {{
 *   ok: boolean;
 *   reason: string;
 *   command?: string;
 *   gates?: ReceiptGate[];
 * }} Verdict
 */

/**
 * @param {string} cwd
 * @param {string[]} args
 * @param {NodeJS.ProcessEnv} [env]
 */
function git(cwd, args, env) {
  const result = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, ...env },
  });
  return {
    status: result.status ?? 1,
    stdout: result.stdout.trim(),
    stderr: result.stderr.trim(),
  };
}

/**
 * @param {string} cwd
 * @param {string[]} args
 */
export function gitOut(cwd, args) {
  const result = git(cwd, args);
  if (result.status !== 0) {
    throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
  }
  return result.stdout;
}

/**
 * The tree git would write for `head` merged with `base`, or the files that
 * conflict. No merge base is passed, so git finds it.
 *
 * @param {string} head
 * @param {string} base
 * @param {string} cwd
 * @returns {Merged}
 */
export function mergedTree(head, base, cwd) {
  const result = git(cwd, [
    'merge-tree',
    '--write-tree',
    '--name-only',
    head,
    base,
  ]);
  const [tree = '', ...rest] = result.stdout.split('\n');
  if (result.status === 0) return { ok: true, tree };
  if (result.status !== 1) {
    throw new Error(`git merge-tree ${head} ${base}: ${result.stderr}`);
  }
  const blank = rest.indexOf('');
  const files = (blank === -1 ? rest : rest.slice(0, blank)).filter(
    (line) => line !== '',
  );
  return { ok: false, files };
}

/**
 * The tree of what is on disk now, through a throwaway index so a dirty
 * working directory is not mistaken for the commit.
 *
 * @param {string} cwd
 */
export function workingTree(cwd) {
  const dir = mkdtempSync(path.join(tmpdir(), 'receipt-index-'));
  const env = { GIT_INDEX_FILE: path.join(dir, 'index') };
  try {
    const add = git(cwd, ['add', '-A'], env);
    if (add.status !== 0) throw new Error(`git add -A: ${add.stderr}`);
    const write = git(cwd, ['write-tree'], env);
    if (write.status !== 0) throw new Error(`git write-tree: ${write.stderr}`);
    return write.stdout;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** @param {string} cwd */
export function receiptDir(cwd) {
  const common = gitOut(cwd, ['rev-parse', '--git-common-dir']);
  return path.join(path.resolve(cwd, common), 'verify-receipts');
}

/**
 * @param {string} cwd
 * @param {string} tree
 */
export function receiptPath(cwd, tree) {
  return path.join(receiptDir(cwd), `${tree}.json`);
}

/** @param {unknown} value @returns {string} */
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries
      .map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

/** @param {Omit<Receipt, 'digest'>} body */
export function digestOf(body) {
  return createHash('sha256').update(canonical(body)).digest('hex');
}

/**
 * @param {Facts} facts
 * @returns {Receipt}
 */
export function buildReceipt(facts) {
  const failed = facts.gates.filter((gate) => gate.exit !== 0);
  /** @type {Result} */
  let result = 'PASSED';
  /** @type {string | undefined} */
  let reason;
  if (facts.interrupted) {
    result = 'INTERRUPTED';
    reason = 'the run did not finish';
  } else if (failed.length > 0) {
    result = 'FAILED';
    reason = `gates failed: ${failed.map((gate) => gate.name).join(', ')}`;
  } else if (facts.mergedTree === null) {
    result = 'FAILED';
    reason = `head does not merge with origin/main: ${facts.conflictFiles.join(', ')}`;
  } else if (facts.tree !== facts.commitTree) {
    result = 'FAILED';
    reason = 'the working tree has edits that are not committed';
  } else if (facts.tree !== facts.mergedTree) {
    result = 'FAILED';
    reason = 'the branch does not contain origin/main; rebase, then rerun';
  }
  const body = {
    schema: /** @type {const} */ (1),
    commit: facts.commit,
    base: facts.base,
    tree: facts.tree,
    mergedTree: facts.mergedTree,
    gates: facts.gates,
    result,
    reason,
    startedAt: facts.startedAt,
    endedAt: facts.endedAt,
  };
  return { ...body, digest: digestOf(body) };
}

/**
 * One file per tree, written to a temporary name and renamed into place.
 *
 * @param {string} cwd
 * @param {Receipt} receipt
 */
export function writeReceipt(cwd, receipt) {
  const file = receiptPath(cwd, receipt.tree);
  mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${String(process.pid)}.tmp`;
  writeFileSync(temp, `${JSON.stringify(receipt, null, 2)}\n`);
  renameSync(temp, file);
}

/**
 * @param {string} file
 * @returns {Receipt | null}
 */
function readReceipt(file) {
  try {
    /** @type {unknown} */
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    return /** @type {Receipt} */ (parsed);
  } catch {
    return null;
  }
}

/**
 * @param {string} cwd
 * @param {string} head
 * @returns {Receipt | null}
 */
function newestReceiptFor(cwd, head) {
  const dir = receiptDir(cwd);
  /** @type {string[]} */
  let names;
  try {
    names = readdirSync(dir);
  } catch {
    return null;
  }
  const found = names
    .filter((name) => name.endsWith('.json'))
    .map((name) => readReceipt(path.join(dir, name)))
    .filter((item) => item?.commit === head)
    .map((item) => /** @type {Receipt} */ (item));
  found.sort((a, b) => (a.endedAt < b.endedAt ? 1 : -1));
  return found[0] ?? null;
}

/**
 * @param {string} reason
 * @returns {Verdict}
 */
const refuse = (reason) => ({ ok: false, reason, command: RERUN });

const short = (/** @type {string} */ sha) => sha.slice(0, 9);

/**
 * `objects` is the repository that holds `head`, when that is not `cwd`.
 *
 * @param {{ head: string; base: string; cwd: string; gateNames: readonly string[]; objects?: string }} input
 * @returns {Verdict}
 */
export function checkReceipt({ head, base, cwd, gateNames, objects = cwd }) {
  const merged = mergedTree(head, base, objects);
  if (!merged.ok) {
    return {
      ok: false,
      reason: `${short(head)} does not merge with origin/main (${short(base)}): ${merged.files.join(', ')}. Rebase, then run \`${RERUN}\`.`,
    };
  }
  const receipt =
    readReceipt(receiptPath(cwd, merged.tree)) ?? newestReceiptFor(cwd, head);
  if (receipt === null) {
    return refuse(`no receipt for ${short(head)} merged with origin/main`);
  }
  const { digest, ...body } = receipt;
  if (digestOf(body) !== digest) {
    return refuse('the receipt was edited by hand: its digest does not match');
  }
  if (receipt.commit !== head) {
    return refuse(
      `the receipt is for commit ${short(receipt.commit)}, not ${short(head)}`,
    );
  }
  if (receipt.result !== 'PASSED') {
    return refuse(
      `the run ${receipt.result}${receipt.reason === undefined ? '' : `: ${receipt.reason}`}`,
    );
  }
  if (receipt.base !== base) {
    return refuse(
      `origin/main moved since the run: receipt used ${short(receipt.base)}, now ${short(base)}. Rebase onto it first if needed`,
    );
  }
  if (receipt.tree !== merged.tree) {
    return refuse(
      `the tree tested (${short(receipt.tree)}) is not ${short(head)} merged with origin/main (${short(merged.tree)})`,
    );
  }
  const ran = receipt.gates.map((gate) => gate.name);
  if (ran.join('\n') !== gateNames.join('\n')) {
    return refuse(
      `the receipt's gate list differs from this checkout's scripts/gates.mjs (ran ${String(ran.length)}, expected ${String(gateNames.length)})`,
    );
  }
  return { ok: true, reason: 'receipt matches', gates: receipt.gates };
}

/**
 * Fetch origin's main and return its commit.
 *
 * @param {string} cwd
 */
export function fetchBase(cwd) {
  const fetched = git(cwd, ['fetch', '--quiet', 'origin', 'main']);
  if (fetched.status !== 0) {
    throw new Error(`git fetch origin main failed: ${fetched.stderr}`);
  }
  return gitOut(cwd, ['rev-parse', 'refs/remotes/origin/main']);
}

/**
 * Clone origin afresh, merge the pull request's head with main there, and look
 * the receipt up in this repository's common dir.
 *
 * @param {{ number: number; cwd: string; gateNames: readonly string[] }} input
 * @returns {{ status: 'conflict'; files: string[]; head: string; base: string } | { status: 'checked'; head: string; base: string; verdict: Verdict }}
 */
export function checkPullRequest({ number, cwd, gateNames }) {
  const remote = gitOut(cwd, ['remote', 'get-url', 'origin']);
  const dir = mkdtempSync(path.join(tmpdir(), 'receipt-pr-'));
  try {
    gitOut(dir, ['clone', '--quiet', '--bare', remote, dir]);
    gitOut(dir, [
      'fetch',
      '--quiet',
      'origin',
      `refs/pull/${String(number)}/head:refs/receipt/pr`,
    ]);
    const head = gitOut(dir, ['rev-parse', 'refs/receipt/pr']);
    const base = gitOut(dir, ['rev-parse', 'refs/heads/main']);
    const merged = mergedTree(head, base, dir);
    if (!merged.ok)
      return { status: 'conflict', files: merged.files, head, base };
    const verdict = checkReceipt({ head, base, cwd, gateNames, objects: dir });
    return { status: 'checked', head, base, verdict };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
