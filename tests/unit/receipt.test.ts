import { execFileSync, spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { GATES } from '../../scripts/gates.mjs';
import {
  buildReceipt,
  checkReceipt,
  mergedTree,
  receiptPath,
  workingTree,
  writeReceipt,
} from '../../scripts/lib/receipt.mjs';

const script = path.resolve('scripts/receipt.mjs');
const gateNames = GATES.map((gate) => gate.name);

function git(cwd: string, ...args: string[]) {
  return execFileSync(
    'git',
    ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args],
    { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  ).trim();
}

function commit(dir: string, file: string, body: string) {
  mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  writeFileSync(path.join(dir, file), body);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', `edit ${file}`);
  return git(dir, 'rev-parse', 'HEAD');
}

function fixture() {
  const root = mkdtempSync(path.join(tmpdir(), 'receipt-'));
  const origin = path.join(root, 'origin.git');
  const work = path.join(root, 'work');
  git(root, 'init', '-q', '--bare', '-b', 'main', origin);
  git(root, 'clone', '-q', origin, work);
  git(work, 'checkout', '-q', '-b', 'main');
  commit(work, 'a.txt', 'a\n');
  git(work, 'push', '-q', 'origin', 'main');
  git(work, 'checkout', '-q', '-b', 'topic');
  return { root, origin, work };
}

function pushToMain(
  f: { root: string; origin: string },
  file: string,
  body: string,
) {
  const other = path.join(f.root, `other-${file}`);
  git(f.root, 'clone', '-q', f.origin, other);
  commit(other, file, body);
  git(other, 'push', '-q', 'origin', 'HEAD:main');
}

function passingGates() {
  return gateNames.map((name) => ({ name, exit: 0, seconds: 1 }));
}

function facts(work: string, over: Record<string, unknown> = {}) {
  const base = git(work, 'rev-parse', 'origin/main');
  const head = git(work, 'rev-parse', 'HEAD');
  const merged = mergedTree(head, base, work);
  return {
    commit: head,
    base,
    tree: workingTree(work),
    commitTree: git(work, 'rev-parse', 'HEAD^{tree}'),
    mergedTree: merged.ok ? merged.tree : null,
    conflictFiles: merged.ok ? [] : merged.files,
    gates: passingGates(),
    interrupted: false,
    startedAt: '2026-12-13T10:00:00.000Z',
    endedAt: '2026-12-13T10:05:00.000Z',
    ...over,
  };
}

function record(work: string, over: Record<string, unknown> = {}) {
  const receipt = buildReceipt(facts(work, over));
  writeReceipt(work, receipt);
  return receipt;
}

function check(work: string) {
  return checkReceipt({
    head: git(work, 'rev-parse', 'HEAD'),
    base: git(work, 'rev-parse', 'origin/main'),
    cwd: work,
    gateNames,
  });
}

function setUpPassing() {
  const f = fixture();
  commit(f.work, 'b.txt', 'b\n');
  return f;
}

function failing(index: number, exit: number) {
  return gateNames.map((name, i) => ({
    name,
    exit: i === index ? exit : 0,
    seconds: 1,
  }));
}

test('a clean passing run is accepted and lists the gates that ran', () => {
  const { work } = setUpPassing();
  record(work);
  const verdict = check(work);
  expect(verdict.ok).toBe(true);
  expect(verdict.gates?.map((gate: { name: string }) => gate.name)).toEqual(
    gateNames,
  );
});

test('a receipt edited by hand is refused', () => {
  const { work } = setUpPassing();
  const receipt = record(work, { gates: failing(0, 1) });
  const file = receiptPath(work, receipt.tree);
  writeFileSync(
    file,
    readFileSync(file, 'utf8').replace('"FAILED"', '"PASSED"'),
  );
  const verdict = check(work);
  expect(verdict.ok).toBe(false);
  expect(verdict.reason).toMatch(/edited by hand/);
  expect(verdict.command).toBe('npm run verify');
});

test('a receipt for another commit is refused', () => {
  const { work } = setUpPassing();
  record(work);
  commit(work, 'c.txt', 'c\n');
  const verdict = check(work);
  expect(verdict.ok).toBe(false);
  expect(verdict.reason).toMatch(/no receipt/);
  expect(verdict.command).toBe('npm run verify');
});

test('a receipt made before origin/main moved is refused, saying main moved', () => {
  const f = setUpPassing();
  record(f.work);
  pushToMain(f, 'other.txt', 'main moved\n');
  git(f.work, 'fetch', '-q', 'origin', 'main');
  const verdict = check(f.work);
  expect(verdict.ok).toBe(false);
  expect(verdict.reason).toMatch(/origin\/main moved/);
  expect(verdict.command).toBe('npm run verify');
});

test('a failed run is refused and says which gate failed', () => {
  const { work } = setUpPassing();
  record(work, { gates: failing(1, 2) });
  const verdict = check(work);
  expect(verdict.ok).toBe(false);
  expect(verdict.reason).toMatch(/FAILED/);
  expect(verdict.reason).toContain(gateNames[1]);
});

test('an interrupted run leaves a receipt that is refused as interrupted', () => {
  const { work } = setUpPassing();
  record(work, { gates: [], interrupted: true });
  const verdict = check(work);
  expect(verdict.ok).toBe(false);
  expect(verdict.reason).toMatch(/INTERRUPTED/);
});

test('uncommitted edits during the run cannot earn a passing receipt', () => {
  const { work } = setUpPassing();
  writeFileSync(path.join(work, 'b.txt'), 'dirty\n');
  expect(record(work).result).toBe('FAILED');
  expect(check(work).ok).toBe(false);
});

test('a branch that has not taken origin/main cannot earn a passing receipt', () => {
  const f = setUpPassing();
  pushToMain(f, 'other.txt', 'main moved\n');
  git(f.work, 'fetch', '-q', 'origin', 'main');
  expect(record(f.work).result).toBe('FAILED');
  expect(check(f.work).ok).toBe(false);
});

test('a receipt whose gate list differs from this checkout is refused', () => {
  const { work } = setUpPassing();
  record(work, { gates: passingGates().slice(1) });
  const verdict = check(work);
  expect(verdict.ok).toBe(false);
  expect(verdict.reason).toMatch(/gate list/);
});

test('mergedTree names the conflicting files and returns no tree', () => {
  const f = fixture();
  commit(f.work, 'a.txt', 'topic version\n');
  pushToMain(f, 'a.txt', 'main version\n');
  git(f.work, 'fetch', '-q', 'origin', 'main');
  const merged = mergedTree(
    git(f.work, 'rev-parse', 'HEAD'),
    git(f.work, 'rev-parse', 'origin/main'),
    f.work,
  );
  expect(merged.ok).toBe(false);
  expect(merged.ok ? [] : merged.files).toEqual(['a.txt']);
});

test('receipts live outside the working tree, one file per tree', () => {
  const { work } = setUpPassing();
  const receipt = record(work);
  const file = receiptPath(work, receipt.tree);
  expect(readdirSync(path.dirname(file))).toEqual([`${receipt.tree}.json`]);
  expect(git(work, 'status', '--porcelain')).toBe('');
});

function run(cwd: string, ...args: string[]) {
  return spawnSync('node', [script, ...args], { cwd, encoding: 'utf8' });
}

test('receipt check exits 1 with the reason and the command, then 0 once a passing receipt exists', () => {
  const { work } = setUpPassing();
  const head = git(work, 'rev-parse', 'HEAD');
  const refused = run(work, 'check', '--head', head);
  expect(refused.status).toBe(1);
  expect(refused.stdout + refused.stderr).toMatch(/no receipt/);
  expect(refused.stdout + refused.stderr).toContain('npm run verify');
  record(work);
  expect(run(work, 'check', '--head', head).status).toBe(0);
});

test('receipt check fetches origin main, so a main that moved on the remote is seen', () => {
  const f = setUpPassing();
  record(f.work);
  const head = git(f.work, 'rev-parse', 'HEAD');
  pushToMain(f, 'other.txt', 'main moved\n');
  const refused = run(f.work, 'check', '--head', head);
  expect(refused.status).toBe(1);
  expect(refused.stdout + refused.stderr).toMatch(/origin\/main moved/);
});

function openPull(f: { origin: string; work: string }, number: number) {
  git(f.work, 'push', '-q', f.origin, `HEAD:refs/pull/${String(number)}/head`);
}

test('receipt pr says PASS with the gates when the pull request head has a receipt', () => {
  const f = setUpPassing();
  record(f.work);
  openPull(f, 7);
  const out = run(f.work, 'pr', '7');
  expect(out.status).toBe(0);
  expect(out.stdout).toMatch(/PASS/);
  for (const name of gateNames) expect(out.stdout).toContain(name);
});

test('receipt pr says REFUSED when the head has no receipt', () => {
  const f = setUpPassing();
  openPull(f, 7);
  const out = run(f.work, 'pr', '7');
  expect(out.status).toBe(1);
  expect(out.stdout).toMatch(/REFUSED/);
  expect(out.stdout).toMatch(/no receipt/);
});

test('receipt pr exits 3 naming the conflicting files when the pull request does not merge', () => {
  const f = fixture();
  commit(f.work, 'a.txt', 'topic version\n');
  openPull(f, 9);
  pushToMain(f, 'a.txt', 'main version\n');
  const out = run(f.work, 'pr', '9');
  expect(out.status).toBe(3);
  expect(out.stdout + out.stderr).toContain('a.txt');
});
