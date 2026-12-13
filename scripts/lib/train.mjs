import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const UNKNOWN_GATE = 'unknown gate, see output';
const NOTE_MAX = 240;

/** @param {number} n */
const pr = (n) => `#${String(n)}`;

/**
 * @template T
 * @typedef {T | Promise<T>} Maybe
 */

/**
 * @typedef {{ number: number, headSha: string, changedLines: number, body: string, title: string }} Candidate
 * @typedef {{
 *   list: (numbers: number[] | null) => Maybe<Candidate[]>,
 *   view: (n: number) => Maybe<{ state: string, headSha: string }>,
 *   merge: (n: number, headSha: string) => Maybe<void>,
 *   comment: (n: number, text: string) => Maybe<void>,
 *   mainTree?: () => Maybe<string>,
 * }} Forge
 * @typedef {{ kind: 'conflict', files: string[] } | { kind: 'gate', name: string }} DropReason
 * @typedef {{ kind: 'landed', number: number, tree: string }
 *   | { kind: 'ready', number: number, tree: string }
 *   | { kind: 'dropped', number: number, reason: DropReason }
 *   | { kind: 'refused', number: number, reason: string }} Outcome
 * @typedef {{
 *   numbers: number[] | null,
 *   land: boolean,
 *   forge: Forge,
 *   verify: (dir: string) => Maybe<number>,
 *   install: (dir: string) => Maybe<void>,
 *   board: (kind: string, text: string) => Maybe<void>,
 *   makeClone: () => Maybe<string>,
 * }} TrainPorts
 * @typedef {{ tree: string | null, outcomes: Outcome[] }} TrainResult
 * @typedef {{ name: string, exit: number }} Gate
 * @typedef {{ number: number, sha: string, after: string }} Added
 */

/**
 * @param {string} cwd
 * @param {string[]} args
 */
function git(cwd, args) {
  const result = spawnSync(
    'git',
    ['-c', 'user.name=train', '-c', 'user.email=train@localhost', ...args],
    { cwd, encoding: 'utf8' },
  );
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
function gitOut(cwd, args) {
  const result = git(cwd, args);
  if (result.status !== 0) {
    throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
  }
  return result.stdout;
}

/**
 * @param {string} text
 * @returns {boolean}
 */
export function gitIsNewEnough(text) {
  const match = /git version (\d+)\.(\d+)/.exec(text);
  if (!match) return false;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  return major > 2 || (major === 2 && minor >= 38);
}

/**
 * @param {string} text
 * @returns {number[]}
 */
export function parseDonePrs(text) {
  /** @type {number[]} */
  const found = [];
  for (const line of text.split('\n')) {
    const fields = line.split('\t');
    if (fields[3] !== 'done') continue;
    for (const match of fields
      .slice(5)
      .join('\t')
      .matchAll(/\/pull\/(\d+)/g)) {
      const number = Number(match[1]);
      if (!found.includes(number)) found.push(number);
    }
  }
  return found;
}

/**
 * @param {string} body
 * @returns {boolean}
 */
function namesCrossReview(body) {
  return /cross-review/i.test(body);
}

/**
 * @param {string} dir
 * @param {string} tree
 * @returns {Promise<{ module: boolean, gates: Gate[] }>}
 */
async function readReceipt(dir, tree) {
  const modulePath = path.join(dir, 'scripts', 'lib', 'receipt.mjs');
  if (!existsSync(modulePath)) return { module: false, gates: [] };
  try {
    /** @type {unknown} */
    const loaded = await import(pathToFileURL(modulePath).href);
    const receipt =
      /** @type {{ receiptPath: (cwd: string, tree: string) => string }} */ (
        loaded
      );
    const file = receipt.receiptPath(dir, tree);
    /** @type {unknown} */
    const raw = JSON.parse(readFileSync(file, 'utf8'));
    const parsed = /** @type {{ gates?: Gate[] }} */ (raw);
    return { module: true, gates: parsed.gates ?? [] };
  } catch {
    return { module: true, gates: [] };
  }
}

/**
 * @param {{ module: boolean, gates: Gate[] }} receipt
 */
function failingGate(receipt) {
  const bad = receipt.gates.filter((gate) => gate.exit !== 0);
  return bad.length > 0
    ? bad.map((gate) => gate.name).join(', ')
    : UNKNOWN_GATE;
}

/**
 * @param {{ module: boolean, gates: Gate[] }} receipt
 */
function gateList(receipt) {
  if (!receipt.module) return 'no receipt module';
  if (receipt.gates.length === 0) return 'receipt has no gate list';
  return receipt.gates
    .map((gate) => `${gate.name}=${String(gate.exit)}`)
    .join(' ');
}

/**
 * @param {TrainPorts} ports
 * @returns {Promise<TrainResult>}
 */
export async function runTrain(ports) {
  const { forge } = ports;
  const found = await forge.list(ports.numbers);
  const ordered = [...found].sort(
    (a, b) => a.changedLines - b.changedLines || a.number - b.number,
  );
  /** @type {Map<number, Outcome>} */
  const outcomes = new Map();
  /** @type {Map<number, string>} */
  const verdictExtra = new Map();
  /** @type {Candidate[]} */
  const eligible = [];
  for (const candidate of ordered) {
    if (namesCrossReview(candidate.body)) eligible.push(candidate);
    else {
      outcomes.set(candidate.number, {
        kind: 'refused',
        number: candidate.number,
        reason: 'body names no cross-review seat',
      });
    }
  }

  const dir = await ports.makeClone();
  gitOut(dir, ['fetch', '-q', 'origin', 'main']);
  const base = gitOut(dir, ['rev-parse', 'origin/main']);
  gitOut(dir, ['checkout', '-q', '--detach', base]);

  /** @type {Added[]} */
  const added = [];
  for (const candidate of eligible) {
    const ref = `refs/train/${String(candidate.number)}`;
    gitOut(dir, [
      'fetch',
      '-q',
      'origin',
      `+refs/pull/${String(candidate.number)}/head:${ref}`,
    ]);
    const fetched = gitOut(dir, ['rev-parse', ref]);
    if (fetched !== candidate.headSha) {
      outcomes.set(candidate.number, {
        kind: 'refused',
        number: candidate.number,
        reason: `head moved while listing: ${pr(candidate.number)} listed ${candidate.headSha}, fetched ${fetched}`,
      });
      continue;
    }
    const merged = git(dir, ['merge', '--no-edit', candidate.headSha]);
    if (merged.status !== 0) {
      const files = gitOut(dir, ['diff', '--name-only', '--diff-filter=U'])
        .split('\n')
        .filter(Boolean);
      gitOut(dir, ['merge', '--abort']);
      outcomes.set(candidate.number, {
        kind: 'dropped',
        number: candidate.number,
        reason: { kind: 'conflict', files },
      });
      continue;
    }
    added.push({
      number: candidate.number,
      sha: candidate.headSha,
      after: gitOut(dir, ['rev-parse', 'HEAD']),
    });
  }

  /** @type {string | null} */
  let tree = null;
  /** @type {{ module: boolean, gates: Gate[] }} */
  let receipt = { module: false, gates: [] };
  while (added.length > 0) {
    const tip = added[added.length - 1];
    if (!tip) break;
    gitOut(dir, ['reset', '-q', '--hard', tip.after]);
    await ports.install(dir);
    const exit = await ports.verify(dir);
    const tested = gitOut(dir, ['rev-parse', 'HEAD^{tree}']);
    receipt = await readReceipt(dir, tested);
    if (exit === 0) {
      tree = tested;
      break;
    }
    const name = failingGate(receipt);
    added.pop();
    outcomes.set(tip.number, {
      kind: 'dropped',
      number: tip.number,
      reason: { kind: 'gate', name },
    });
    verdictExtra.set(
      tip.number,
      `tested tree ${tested}; gates: ${gateList(receipt)}`,
    );
  }

  if (tree !== null && added.length > 0) {
    if (ports.land) {
      await land(ports, dir, base, tree, added, outcomes);
    } else {
      for (const item of added) {
        outcomes.set(item.number, { kind: 'ready', number: item.number, tree });
      }
    }
  }

  const results = ordered.flatMap((candidate) => {
    const outcome = outcomes.get(candidate.number);
    return outcome ? [outcome] : [];
  });
  /** @type {Error | null} */
  let mismatch = null;
  if (results.some((o) => o.kind === 'landed')) {
    const main = await currentMainTree(ports, dir);
    if (main !== tree) {
      mismatch = new Error(
        `origin/main tree ${main} differs from tested tree ${String(tree)}`,
      );
    }
  }
  try {
    for (const outcome of results) {
      await report(
        ports,
        outcome,
        verdictExtra.get(outcome.number),
        tree,
        receipt,
      );
    }
  } catch (error) {
    if (mismatch === null) throw error;
  }
  if (mismatch !== null) throw mismatch;
  return { tree, outcomes: results };
}

/**
 * @param {TrainPorts} ports
 * @param {string} dir
 */
async function currentMainTree(ports, dir) {
  if (ports.forge.mainTree) return ports.forge.mainTree();
  gitOut(dir, ['fetch', '-q', 'origin', 'main']);
  return gitOut(dir, ['rev-parse', 'FETCH_HEAD^{tree}']);
}

/**
 * @param {TrainPorts} ports
 * @param {string} dir
 * @param {string} base
 * @param {string} tree
 * @param {Added[]} added
 * @param {Map<number, Outcome>} outcomes
 */
async function land(ports, dir, base, tree, added, outcomes) {
  gitOut(dir, ['fetch', '-q', 'origin', 'main']);
  const nowMain = gitOut(dir, ['rev-parse', 'FETCH_HEAD']);
  /** @type {string[]} */
  const problems = [];
  if (nowMain !== base) problems.push(`main moved from ${base} to ${nowMain}`);
  for (const item of added) {
    const view = await ports.forge.view(item.number);
    if (view.state !== 'OPEN') {
      problems.push(`${pr(item.number)} is ${view.state}, not OPEN`);
    } else if (view.headSha !== item.sha) {
      problems.push(
        `${pr(item.number)} head moved from tested ${item.sha} to ${view.headSha}`,
      );
    }
  }
  if (problems.length > 0) {
    const reason = `landed nothing: ${problems.join('; ')}`;
    for (const item of added) {
      outcomes.set(item.number, {
        kind: 'refused',
        number: item.number,
        reason,
      });
    }
    return;
  }
  for (const item of added) {
    await ports.forge.merge(item.number, item.sha);
    const view = await ports.forge.view(item.number);
    if (view.state !== 'MERGED') {
      throw new Error(
        `${pr(item.number)} is ${view.state} after merge, expected MERGED`,
      );
    }
    outcomes.set(item.number, { kind: 'landed', number: item.number, tree });
  }
}

/**
 * @param {Outcome} outcome
 * @returns {string}
 */
function describe(outcome) {
  switch (outcome.kind) {
    case 'landed':
      return `${pr(outcome.number)} landed on tree ${outcome.tree}`;
    case 'ready':
      return `${pr(outcome.number)} would land on tree ${outcome.tree}`;
    case 'refused':
      return `${pr(outcome.number)} refused: ${outcome.reason}`;
    case 'dropped':
      return outcome.reason.kind === 'conflict'
        ? `${pr(outcome.number)} dropped: conflict in ${outcome.reason.files.join(', ')}`
        : `${pr(outcome.number)} dropped: failed gate ${outcome.reason.name}`;
  }
}

/**
 * @param {TrainPorts} ports
 * @param {Outcome} outcome
 * @param {string | undefined} extra
 * @param {string | null} tree
 * @param {{ module: boolean, gates: Gate[] }} receipt
 */
async function report(ports, outcome, extra, tree, receipt) {
  const detail =
    extra ??
    (tree === null
      ? 'no tree passed'
      : `tested tree ${tree}; gates: ${gateList(receipt)}`);
  await ports.forge.comment(
    outcome.number,
    `train: ${describe(outcome)}\n${detail}`,
  );
  if (outcome.kind === 'landed' || outcome.kind === 'dropped') {
    await ports.board('note', describe(outcome).slice(0, NOTE_MAX));
  }
}
