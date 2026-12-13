import {
  mkdir,
  mkdtemp,
  utimes,
  readdir,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import {
  classify,
  failedTests,
  runSabotage,
  type Exec,
  type Patch,
} from '../../scripts/sabotage.mjs';
import { sweepStale } from '../../scripts/lib/scratch-copy.mjs';

describe('classify', () => {
  test.each<[Parameters<typeof classify>[0], string]>([
    [{ applied: false, status: 1, failed: [] }, 'stale'],
    [{ applied: false, status: 0, failed: [] }, 'stale'],
    [{ applied: true, status: 0, failed: [] }, 'missed'],
    [{ applied: true, status: 1, failed: ['a > b > c'] }, 'caught'],
    [{ applied: true, status: 1, failed: [] }, 'unproven'],
  ])('%j is %s', (outcome, verdict) => {
    expect(classify(outcome)).toBe(verdict);
  });
});

describe('failedTests', () => {
  test('names failed tests as project, file and title', () => {
    const report = JSON.stringify({
      suites: [
        {
          suites: [
            {
              specs: [
                {
                  title: 'shows the card',
                  file: 'motion.spec.ts',
                  tests: [
                    { projectName: 'offline-phone', status: 'unexpected' },
                    { projectName: 'offline-desktop', status: 'expected' },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });
    expect(failedTests(report)).toEqual([
      'offline-phone > motion.spec.ts > shows the card',
    ]);
  });

  test('reads a broken report as no failures', () => {
    expect(failedTests('not json')).toEqual([]);
  });
});

const BAD = 'BROKEN';

function report(failing: string[]) {
  return JSON.stringify({
    specs: failing.map((title) => ({
      title,
      file: 'a.spec.ts',
      tests: [{ projectName: 'offline-desktop', status: 'unexpected' }],
    })),
  });
}

describe('runSabotage', () => {
  let repo = '';
  let calls: string[] = [];
  let lines: string[] = [];

  beforeEach(async () => {
    repo = await mkdtemp(path.join(tmpdir(), 'sabotage-test-repo-'));
    await mkdir(path.join(repo, 'src'));
    await writeFile(path.join(repo, 'src', 'page.txt'), 'one\ntwo\n');
    calls = [];
    lines = [];
  });

  afterEach(async () => {
    await rm(repo, { recursive: true, force: true });
  });

  const patch = (name: string, from: string): Patch => ({
    name,
    why: 'test',
    edits: [{ file: 'src/page.txt', from, to: BAD }],
  });

  const exec =
    (catches: (text: string) => string[]): Exec =>
    async (_command, _args, dir, env) => {
      const text = await readFile(path.join(dir, 'src', 'page.txt'), 'utf8');
      calls.push(text);
      const failing = catches(text);
      await writeFile(env?.PLAYWRIGHT_JSON_OUTPUT_NAME ?? '', report(failing));
      return { status: failing.length > 0 ? 1 : 0, output: '' };
    };

  const go = (patches: Patch[], runner: Exec) =>
    runSabotage({
      exec: runner,
      patches,
      repo,
      log: (line) => lines.push(line),
    });

  const catchesBroken = exec((text) =>
    text.includes(BAD) ? ['card is visible'] : [],
  );

  test('exits zero when every patch is caught', async () => {
    const result = await go(
      [patch('first', 'one'), patch('second', 'two')],
      catchesBroken,
    );
    expect(result.ok).toBe(true);
    expect(lines.map((line) => line.split('  ').slice(0, 2).join(' '))).toEqual(
      ['CAUGHT first', 'CAUGHT second', expect.stringContaining('TOTAL')],
    );
    expect(lines[0]).toContain('offline-desktop > a.spec.ts > card is visible');
  });

  test('fails and names a patch the suite does not catch', async () => {
    const blind = exec((text) =>
      text.includes(`${BAD}\ntwo`) ? ['card is visible'] : [],
    );
    const result = await go(
      [patch('seen', 'one'), patch('unseen', 'two')],
      blind,
    );
    expect(result.ok).toBe(false);
    expect(lines).toContainEqual(expect.stringMatching(/^MISSED {2}unseen /));
  });

  test('fails and names a patch whose edit text is absent', async () => {
    const result = await go([patch('gone', 'absent text')], catchesBroken);
    expect(result.ok).toBe(false);
    expect(lines).toContainEqual(expect.stringMatching(/^STALE {2}gone /));
  });

  test('fails a patch whose edit text occurs twice', async () => {
    await writeFile(path.join(repo, 'src', 'page.txt'), 'x\nx\n');
    const result = await go([patch('twice', 'x')], catchesBroken);
    expect(result.ok).toBe(false);
    expect(lines).toContainEqual(expect.stringMatching(/^STALE {2}twice /));
  });

  test('stops before any patch when the unpatched suite is red', async () => {
    const red = exec(() => ['already failing']);
    const result = await go([patch('first', 'one')], red);
    expect(result.ok).toBe(false);
    expect(calls).toEqual(['one\ntwo\n']);
    expect(lines).toEqual([expect.stringContaining('BASELINE RED')]);
  });

  test('leaves no scratch folder behind', async () => {
    const scratch = async () =>
      (await readdir(tmpdir())).filter(
        (name) =>
          name.startsWith('sabotage-') && !name.startsWith('sabotage-test-'),
      );
    const before = await scratch();
    await go([patch('first', 'one')], catchesBroken);
    expect(await scratch()).toEqual(before);
  });
});

describe('sweepStale', () => {
  const prefix = `sweep-test-${String(Date.now())}-`;
  let base = '';

  beforeEach(async () => {
    base = await mkdtemp(path.join(tmpdir(), 'sweep-base-'));
  });

  afterEach(async () => {
    await rm(base, { recursive: true, force: true });
  });

  test('removes a folder older than an hour and keeps a fresh one', async () => {
    const old = `${prefix}old`;
    const fresh = `${prefix}fresh`;
    const other = 'unrelated-folder';
    for (const name of [old, fresh, other]) {
      await mkdir(path.join(base, name));
    }
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
    await utimes(path.join(base, old), twoHoursAgo, twoHoursAgo);
    await utimes(path.join(base, other), twoHoursAgo, twoHoursAgo);
    const removed = await sweepStale(prefix, base);
    expect(removed).toEqual([old]);
    expect((await readdir(base)).sort()).toEqual([other, fresh].sort());
  });
});
