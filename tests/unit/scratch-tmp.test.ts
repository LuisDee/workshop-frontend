import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { runInScratchTmp, scratchPath } from '../../scripts/scratch-tmp.mjs';

const root = '/some/worktree';
let tmp = '';

beforeEach(() => {
  tmp = mkdtempSync(path.join(tmpdir(), 'scratch-tmp-test-'));
});
afterEach(() => {
  rmSync(tmp, { recursive: true, force: true });
});

// The stub gate writes a temp file where os.tmpdir() points, then reports
// what it saw to a file outside the scratch folder.
const stub = (exitCode: number) => `
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const file = path.join(os.tmpdir(), 'stub-gate-file');
const staleSeen = fs.existsSync(path.join(os.tmpdir(), 'stale'));
fs.writeFileSync(file, 'x');
fs.writeFileSync(process.env.REPORT, JSON.stringify({ tmpdir: os.tmpdir(), file, staleSeen }));
process.exit(${String(exitCode)});
`;

const runStub = (exitCode: number) =>
  runInScratchTmp(process.execPath, ['-e', stub(exitCode)], {
    root,
    tmp,
    cwd: tmp,
    stdio: 'ignore',
    env: { REPORT: path.join(tmp, 'report.json') },
  });

const report = () =>
  JSON.parse(readFileSync(path.join(tmp, 'report.json'), 'utf8')) as {
    tmpdir: string;
    file: string;
    staleSeen: boolean;
  };

test('a stub gate writes its temp file inside the folder, and the folder is gone after', async () => {
  const result = await runStub(0);
  expect(result.status).toBe(0);
  expect(report().tmpdir).toBe(scratchPath(root, tmp));
  expect(report().file).toBe(
    path.join(scratchPath(root, tmp), 'stub-gate-file'),
  );
  expect(existsSync(scratchPath(root, tmp))).toBe(false);
});

test('the folder is short and per worktree', () => {
  const first = scratchPath('/a/worktree', tmp);
  expect(path.basename(first)).toMatch(
    /^workshop-verify-[0-9a-f]{8}\.noindex$/,
  );
  expect(scratchPath('/b/worktree', tmp)).not.toBe(first);
  expect(scratchPath('/a/worktree', tmp)).toBe(first);
});

test('a folder left by a crashed run is cleared before the next run', async () => {
  const leftover = scratchPath(root, tmp);
  mkdirSync(leftover, { recursive: true });
  writeFileSync(path.join(leftover, 'stale'), 'old');
  const result = await runStub(0);
  expect(result.status).toBe(0);
  expect(report().staleSeen).toBe(false);
  expect(existsSync(leftover)).toBe(false);
});

test('the folder is removed and the status passed on when the gate fails', async () => {
  const result = await runStub(7);
  expect(result.status).toBe(7);
  expect(existsSync(scratchPath(root, tmp))).toBe(false);
});
