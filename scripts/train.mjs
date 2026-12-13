import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { gitIsNewEnough, parseDonePrs, runTrain } from './lib/train.mjs';

const BOARD_TASK = '2.19';
const FIELDS = 'number,headRefOid,additions,deletions,body,title,state';

/**
 * @param {string} command
 * @param {string[]} args
 * @param {{ cwd?: string, input?: string }} [options]
 */
function capture(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd,
    input: options.input,
    encoding: 'utf8',
  });
  if (result.status !== 0) {
    throw new Error(
      `${command} ${args.join(' ')}: ${result.stderr.trim() || 'exit ' + String(result.status)}`,
    );
  }
  return result.stdout.trim();
}

/**
 * @template T
 * @param {string[]} args
 * @param {(raw: unknown) => T} narrow
 * @returns {T}
 */
function ghJson(args, narrow) {
  /** @type {unknown} */
  const raw = JSON.parse(capture('gh', args));
  return narrow(raw);
}

/**
 * @param {string} command
 * @param {string[]} args
 * @param {string} cwd
 * @returns {Promise<number>}
 */
function inherit(command, args, cwd) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd, stdio: 'inherit' });
    child.on('error', () => {
      resolve(127);
    });
    child.on('exit', (code) => {
      resolve(code ?? 1);
    });
  });
}

/**
 * @param {number} n
 * @returns {import('./lib/train.mjs').Candidate | null}
 */
function candidate(n) {
  const pr = ghJson(
    ['pr', 'view', String(n), '--json', FIELDS],
    (raw) =>
      /** @type {{ number: number, headRefOid: string, additions: number, deletions: number, body: string, title: string, state: string }} */ (
        raw
      ),
  );
  if (pr.state !== 'OPEN') return null;
  return {
    number: pr.number,
    headSha: pr.headRefOid,
    changedLines: pr.additions + pr.deletions,
    body: pr.body,
    title: pr.title,
  };
}

/** @type {import('./lib/train.mjs').Forge} */
const forge = {
  list(numbers) {
    const wanted =
      numbers ??
      ghJson(
        ['pr', 'list', '--state', 'open', '--json', 'number'],
        (raw) => /** @type {{ number: number }[]} */ (raw),
      ).map((pr) => pr.number);
    return wanted.flatMap((n) => {
      const found = candidate(n);
      return found ? [found] : [];
    });
  },
  view(n) {
    const pr = ghJson(
      ['pr', 'view', String(n), '--json', 'state,headRefOid'],
      (raw) => /** @type {{ state: string, headRefOid: string }} */ (raw),
    );
    return { state: pr.state, headSha: pr.headRefOid };
  },
  merge(n, headSha) {
    capture('gh', [
      'pr',
      'merge',
      String(n),
      '--squash',
      '--match-head-commit',
      headSha,
    ]);
  },
  comment(n, text) {
    capture('gh', ['pr', 'comment', String(n), '--body-file', '-'], {
      input: text,
    });
  },
};

const { BOARD_BIN, BOARD_DIR } = process.env;
const home = os.homedir();
const boardBin = BOARD_BIN ?? path.join(home, 'dev', 'workshop-fleet', 'board');
const boardFile = path.join(
  BOARD_DIR ?? path.join(home, 'dev', 'workshop-fleet', 'state'),
  'board.tsv',
);

const args = process.argv.slice(2);
const land = args.includes('--land');
const explicit = args.filter((arg) => /^\d+$/.test(arg)).map(Number);
const unknown = args.filter((arg) => arg !== '--land' && !/^\d+$/.test(arg));
if (unknown.length > 0) {
  process.stderr.write(`usage: npm run train -- [--land] [<pr> ...]\n`);
  process.exit(2);
}

const gitVersion = capture('git', ['--version']);
if (!gitIsNewEnough(gitVersion)) {
  process.stderr.write(`train needs git 2.38 or newer, found: ${gitVersion}\n`);
  process.exit(2);
}

const numbers =
  explicit.length > 0
    ? explicit
    : parseDonePrs(
        existsSync(boardFile) ? readFileSync(boardFile, 'utf8') : '',
      );
if (numbers.length === 0) {
  process.stdout.write('no pull requests to train\n');
  process.exit(0);
}

const origin = capture('git', ['remote', 'get-url', 'origin']);
/** @type {string[]} */
const clones = [];

try {
  const result = await runTrain({
    numbers,
    land,
    forge,
    install: async (dir) => {
      const code = await inherit('npm', ['ci'], dir);
      if (code !== 0)
        throw new Error(`npm ci failed with exit ${String(code)}`);
    },
    verify: (dir) => inherit('npm', ['run', 'verify'], dir),
    board: (kind, text) => {
      capture(boardBin, ['post', 'all', kind, BOARD_TASK, text]);
    },
    makeClone: () => {
      const dir = mkdtempSync(path.join(os.tmpdir(), 'train-'));
      clones.push(dir);
      capture('git', ['clone', '-q', origin, dir]);
      return dir;
    },
  });
  process.stdout.write(`tested tree: ${result.tree ?? 'none passed'}\n`);
  for (const outcome of result.outcomes) {
    process.stdout.write(`${JSON.stringify(outcome)}\n`);
  }
  if (!land && result.tree !== null) {
    process.stdout.write(
      'dry run: pass --land to merge the ready pull requests\n',
    );
  }
} finally {
  for (const dir of clones) rmSync(dir, { recursive: true, force: true });
}
