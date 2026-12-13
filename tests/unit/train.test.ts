import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import {
  gitIsNewEnough,
  parseDonePrs,
  runTrain,
  type Candidate,
  type Forge,
  type Outcome,
} from '../../scripts/lib/train.mjs';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

function scratch(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'train-test-'));
  dirs.push(dir);
  return dir;
}

function git(cwd: string, ...args: string[]): string {
  return execFileSync(
    'git',
    ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args],
    { cwd, encoding: 'utf8' },
  ).trim();
}

function write(dir: string, file: string, text: string): void {
  mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  writeFileSync(path.join(dir, file), text);
}

const CROSS = '## Verification\ncross-review: codex ran, no findings\n';

interface Pr {
  changedLines: number;
  body: string;
  title: string;
  state: string;
}

class World {
  bare = scratch();
  work = scratch();
  prs = new Map<number, Pr>();

  constructor(base: Record<string, string>) {
    git(this.bare, 'init', '--bare', '-q', '-b', 'main');
    git(this.work, 'clone', '-q', this.bare, '.');
    git(this.work, 'checkout', '-q', '-b', 'main');
    for (const [file, text] of Object.entries(base))
      write(this.work, file, text);
    git(this.work, 'add', '-A');
    git(this.work, 'commit', '-q', '-m', 'base');
    git(this.work, 'push', '-q', 'origin', 'main');
  }

  addPr(
    n: number,
    files: Record<string, string>,
    opts: { changedLines?: number; body?: string } = {},
  ): void {
    git(this.work, 'fetch', '-q', 'origin');
    git(this.work, 'checkout', '-q', '-B', `pr-${String(n)}`, 'origin/main');
    for (const [file, text] of Object.entries(files))
      write(this.work, file, text);
    git(this.work, 'add', '-A');
    git(this.work, 'commit', '-q', '-m', `pr ${String(n)}`);
    git(
      this.work,
      'push',
      '-q',
      '-f',
      'origin',
      `HEAD:refs/pull/${String(n)}/head`,
    );
    this.prs.set(n, {
      changedLines: opts.changedLines ?? 1,
      body: opts.body ?? CROSS,
      title: `feat: pr ${String(n)}`,
      state: 'OPEN',
    });
  }

  moveHead(n: number, file: string, text: string): string {
    git(this.work, 'fetch', '-q', 'origin', `refs/pull/${String(n)}/head`);
    git(this.work, 'checkout', '-q', '-B', `moved-${String(n)}`, 'FETCH_HEAD');
    write(this.work, file, text);
    git(this.work, 'add', '-A');
    git(this.work, 'commit', '-q', '-m', `moved ${String(n)}`);
    git(
      this.work,
      'push',
      '-q',
      '-f',
      'origin',
      `HEAD:refs/pull/${String(n)}/head`,
    );
    return this.head(n);
  }

  advanceMain(file: string, text: string): void {
    git(this.work, 'fetch', '-q', 'origin');
    git(this.work, 'checkout', '-q', '-B', 'main', 'origin/main');
    write(this.work, file, text);
    git(this.work, 'add', '-A');
    git(this.work, 'commit', '-q', '-m', 'other work');
    git(this.work, 'push', '-q', 'origin', 'main');
  }

  head(n: number): string {
    return git(this.bare, 'rev-parse', `refs/pull/${String(n)}/head`);
  }

  mainTree(): string {
    return git(this.bare, 'rev-parse', 'main^{tree}');
  }

  mainSubjects(): string[] {
    return git(this.bare, 'log', '--format=%s', 'main').split('\n').reverse();
  }

  readonly comments: [number, string][] = [];
  readonly merges: number[] = [];
  commentFails = false;
  squashHook: ((dir: string) => void) | null = null;

  forge(): Forge {
    return {
      list: (numbers) =>
        [...this.prs.entries()]
          .filter(
            ([n, pr]) =>
              pr.state === 'OPEN' && (numbers === null || numbers.includes(n)),
          )
          .map(([n, pr]): Candidate => ({
            number: n,
            headSha: this.head(n),
            changedLines: pr.changedLines,
            body: pr.body,
            title: pr.title,
          })),
      view: (n) => ({
        state: this.prs.get(n)?.state ?? 'CLOSED',
        headSha: this.head(n),
      }),
      merge: (n, headSha) => {
        if (this.head(n) !== headSha)
          throw new Error(`head of ${String(n)} differs`);
        const dir = scratch();
        git(dir, 'clone', '-q', this.bare, '.');
        git(dir, 'merge', '--squash', headSha);
        this.squashHook?.(dir);
        git(dir, 'commit', '-q', '-m', `squash pr ${String(n)}`);
        git(dir, 'push', '-q', 'origin', 'HEAD:main');
        const pr = this.prs.get(n);
        if (pr) pr.state = 'MERGED';
        this.merges.push(n);
      },
      comment: (n, text) => {
        if (this.commentFails) throw new Error('comment failed');
        this.comments.push([n, text]);
      },
    };
  }
}

interface Run {
  outcomes: Outcome[];
  tree: string | null;
  verified: string[][];
  notes: string[];
}

async function train(
  world: World,
  opts: {
    numbers?: number[] | null;
    land?: boolean;
    exit?: (dir: string) => number;
    onVerify?: (dir: string) => void;
    receiptModule?: boolean;
  } = {},
): Promise<Run> {
  const verified: string[][] = [];
  const notes: string[] = [];
  const result = await runTrain({
    numbers: opts.numbers === undefined ? null : opts.numbers,
    land: opts.land ?? false,
    forge: world.forge(),
    install: () => undefined,
    board: (kind, text) => {
      notes.push(`${kind}: ${text}`);
    },
    makeClone: () => {
      const dir = scratch();
      git(dir, 'clone', '-q', world.bare, '.');
      return dir;
    },
    verify: (dir) => {
      const log = git(
        dir,
        'log',
        '--format=%s',
        'origin/main..HEAD',
        '--no-merges',
      );
      verified.push(log.split('\n').filter(Boolean).sort());
      opts.onVerify?.(dir);
      return opts.exit?.(dir) ?? 0;
    },
  });
  return { ...result, verified, notes };
}

const BASE = { 'a.txt': 'a\n', 'b.txt': 'b\n', 'c.txt': 'c\n' };

describe('train order and landing', () => {
  test('the pull request with the fewest changed lines lands first, ties by number', async () => {
    const world = new World(BASE);
    world.addPr(7, { 'big.txt': 'x' }, { changedLines: 90 });
    world.addPr(9, { 'tie-b.txt': 'x' }, { changedLines: 4 });
    world.addPr(8, { 'tie-a.txt': 'x' }, { changedLines: 4 });
    world.addPr(5, { 'small.txt': 'x' }, { changedLines: 1 });
    const run = await train(world, { land: true });
    expect(world.merges).toEqual([5, 8, 9, 7]);
    expect(world.mainSubjects().slice(1)).toEqual([
      'squash pr 5',
      'squash pr 8',
      'squash pr 9',
      'squash pr 7',
    ]);
    expect(run.outcomes.map((o) => o.kind)).toEqual([
      'landed',
      'landed',
      'landed',
      'landed',
    ]);
  });

  test('one verify covers every branch together and main ends on the tested tree', async () => {
    const world = new World(BASE);
    world.addPr(1, { 'one.txt': '1' }, { changedLines: 1 });
    world.addPr(2, { 'two.txt': '2' }, { changedLines: 2 });
    const run = await train(world, { land: true });
    expect(run.verified).toEqual([['pr 1', 'pr 2']]);
    expect(run.tree).toBe(world.mainTree());
    for (const outcome of run.outcomes) {
      expect(outcome).toMatchObject({ kind: 'landed', tree: world.mainTree() });
    }
  });

  test('without land nothing is merged and every pull request is reported ready', async () => {
    const world = new World(BASE);
    world.addPr(1, { 'one.txt': '1' });
    const before = world.mainTree();
    const run = await train(world);
    expect(run.outcomes).toEqual([
      { kind: 'ready', number: 1, tree: expect.any(String) as string },
    ]);
    expect(world.merges).toEqual([]);
    expect(world.mainTree()).toBe(before);
  });
});

describe('train conflicts', () => {
  test('a conflicting branch is left out with its files and the rest still land', async () => {
    const world = new World(BASE);
    world.addPr(1, { 'a.txt': 'one\n' }, { changedLines: 1 });
    world.addPr(2, { 'a.txt': 'two\n', 'other.txt': 'o' }, { changedLines: 5 });
    world.addPr(3, { 'c.txt': 'three\n' }, { changedLines: 9 });
    const run = await train(world, { land: true });
    expect(run.outcomes).toContainEqual({
      kind: 'dropped',
      number: 2,
      reason: { kind: 'conflict', files: ['a.txt'] },
    });
    expect(world.merges).toEqual([1, 3]);
    expect(run.verified).toEqual([['pr 1', 'pr 3']]);
    expect(world.prs.get(2)?.state).toBe('OPEN');
  });
});

describe('train gate failure', () => {
  const receiptModule = `import { writeFileSync } from 'node:fs';
export function receiptPath(cwd, tree) { return cwd + '/.git/verify-receipts/' + tree + '.json'; }
`;

  function breakIfBroken(world: World) {
    return {
      exit: (dir: string) => {
        if (!existsSync(path.join(dir, 'BROKEN'))) return 0;
        const tree = git(dir, 'rev-parse', 'HEAD^{tree}');
        mkdirSync(path.join(dir, '.git', 'verify-receipts'), {
          recursive: true,
        });
        writeFileSync(
          path.join(dir, '.git', 'verify-receipts', `${tree}.json`),
          JSON.stringify({
            gates: [
              { name: 'lint', exit: 0, seconds: 1 },
              { name: 'unit', exit: 1, seconds: 2 },
            ],
          }),
        );
        return 1;
      },
      world,
    };
  }

  test('a branch that breaks a gate is dropped by name and the rest land', async () => {
    const world = new World({
      ...BASE,
      'scripts/lib/receipt.mjs': receiptModule,
    });
    world.addPr(1, { 'one.txt': '1' }, { changedLines: 1 });
    world.addPr(2, { 'two.txt': '2' }, { changedLines: 2 });
    world.addPr(3, { BROKEN: 'x' }, { changedLines: 50 });
    const run = await train(world, {
      land: true,
      exit: breakIfBroken(world).exit,
    });
    expect(run.outcomes).toContainEqual({
      kind: 'dropped',
      number: 3,
      reason: { kind: 'gate', name: 'unit' },
    });
    expect(world.merges).toEqual([1, 2]);
    expect(world.prs.get(3)?.state).toBe('OPEN');
    expect(run.verified).toEqual([
      ['pr 1', 'pr 2', 'pr 3'],
      ['pr 1', 'pr 2'],
    ]);
  });

  test('without a receipt module the failing gate is reported as unknown', async () => {
    const world = new World(BASE);
    world.addPr(1, { 'one.txt': '1' }, { changedLines: 1 });
    world.addPr(2, { BROKEN: 'x' }, { changedLines: 2 });
    const run = await train(world, {
      land: true,
      exit: (dir) => (existsSync(path.join(dir, 'BROKEN')) ? 1 : 0),
    });
    expect(run.outcomes).toContainEqual({
      kind: 'dropped',
      number: 2,
      reason: { kind: 'gate', name: 'unknown gate, see output' },
    });
    expect(world.merges).toEqual([1]);
  });

  test('a single branch that fails alone is dropped and nothing lands', async () => {
    const world = new World(BASE);
    world.addPr(1, { BROKEN: 'x' });
    const run = await train(world, {
      land: true,
      exit: () => 1,
    });
    expect(run.outcomes.map((o) => o.kind)).toEqual(['dropped']);
    expect(run.tree).toBeNull();
    expect(world.merges).toEqual([]);
  });
});

describe('train landing safety', () => {
  test('a pull request whose body names no cross-review is refused', async () => {
    const world = new World(BASE);
    world.addPr(1, { 'one.txt': '1' }, { body: '## Verification\nit works\n' });
    world.addPr(2, { 'two.txt': '2' });
    const run = await train(world, { land: true });
    expect(run.outcomes).toContainEqual({
      kind: 'refused',
      number: 1,
      reason: expect.stringMatching(/cross-review/) as string,
    });
    expect(world.merges).toEqual([2]);
  });

  test('a head that moved after the test lands nothing and names the pull request', async () => {
    const world = new World(BASE);
    world.addPr(1, { 'one.txt': '1' }, { changedLines: 1 });
    world.addPr(2, { 'two.txt': '2' }, { changedLines: 2 });
    const before = world.mainTree();
    let moved = '';
    const run = await train(world, {
      land: true,
      onVerify: () => {
        moved = world.moveHead(2, 'two.txt', 'changed');
      },
    });
    expect(world.merges).toEqual([]);
    expect(world.mainTree()).toBe(before);
    for (const outcome of run.outcomes) expect(outcome.kind).toBe('refused');
    const reasons = run.outcomes.map((o) =>
      o.kind === 'refused' ? o.reason : '',
    );
    expect(reasons.join('\n')).toContain(`#2`);
    expect(reasons.join('\n')).toContain(moved);
  });

  test('a main that moved after the test lands nothing', async () => {
    const world = new World(BASE);
    world.addPr(1, { 'one.txt': '1' });
    const run = await train(world, {
      land: true,
      onVerify: () => {
        world.advanceMain('late.txt', 'late');
      },
    });
    expect(world.merges).toEqual([]);
    expect(run.outcomes).toEqual([
      {
        kind: 'refused',
        number: 1,
        reason: expect.stringMatching(/main moved/) as string,
      },
    ]);
  });

  test('a main tree that differs from the tested tree is an error naming both trees', async () => {
    const world = new World(BASE);
    world.addPr(1, { 'one.txt': '1' });
    world.squashHook = (dir) => {
      write(dir, 'sneaky.txt', 'extra');
      git(dir, 'add', '-A');
    };
    let tested = '';
    const attempt = train(world, {
      land: true,
      onVerify: (dir) => {
        tested = git(dir, 'rev-parse', 'HEAD^{tree}');
      },
    });
    const error = await attempt.then(
      () => new Error('did not throw'),
      (e: unknown) => (e instanceof Error ? e : new Error(String(e))),
    );
    expect(error.message).toContain(tested);
    expect(error.message).toContain(world.mainTree());
  });

  test('a failing comment after the merges does not hide a main tree that differs from the tested tree', async () => {
    const world = new World(BASE);
    world.addPr(1, { 'one.txt': '1' });
    world.commentFails = true;
    world.squashHook = (dir) => {
      write(dir, 'sneaky.txt', 'extra');
      git(dir, 'add', '-A');
    };
    const error = await train(world, { land: true }).then(
      () => new Error('did not throw'),
      (e: unknown) => (e instanceof Error ? e : new Error(String(e))),
    );
    expect(error.message).toContain(world.mainTree());
  });
});

describe('train reporting', () => {
  test('each landed and dropped pull request gets a short board note and a verdict comment with the tested tree', async () => {
    const world = new World(BASE);
    world.addPr(1, { 'one.txt': '1' }, { changedLines: 1 });
    world.addPr(2, { BROKEN: 'x' }, { changedLines: 2 });
    const run = await train(world, {
      land: true,
      exit: (dir) => (existsSync(path.join(dir, 'BROKEN')) ? 1 : 0),
    });
    expect(run.notes).toHaveLength(2);
    for (const note of run.notes) {
      expect(note.startsWith('note: ')).toBe(true);
      expect(note.length - 'note: '.length).toBeLessThan(240);
    }
    expect(run.notes.join('\n')).toMatch(/#1.*landed/);
    expect(run.notes.join('\n')).toMatch(/#2.*dropped/);
    expect(world.comments.map(([n]) => n).sort()).toEqual([1, 2]);
    const landedComment = world.comments.find(([n]) => n === 1)?.[1] ?? '';
    expect(landedComment).toContain(world.mainTree());
    expect(landedComment).toMatch(/no receipt module/);
  });
});

describe('parseDonePrs', () => {
  const row = (kind: string, text: string) =>
    ['2026-12-13T10:00:00', 'Pane', 'Overseer', kind, '2.19', text].join('\t');

  test('takes pull request numbers from done posts only, once each', () => {
    const text = [
      row('done', 'ready https://github.com/o/r/pull/12 verify ok'),
      row('note', 'see https://github.com/o/r/pull/13'),
      row('done', 'again https://github.com/o/r/pull/12'),
      row('done', 'no link here'),
      row('done', 'https://github.com/o/r/pull/7'),
      '',
    ].join('\n');
    expect(parseDonePrs(text)).toEqual([12, 7]);
  });

  test('an empty board gives no pull requests', () => {
    expect(parseDonePrs('')).toEqual([]);
  });
});

describe('gitIsNewEnough', () => {
  test.each([
    ['git version 2.39.5 (Apple Git-154)', true],
    ['git version 2.38.0', true],
    ['git version 2.37.9', false],
    ['git version 1.9.0', false],
    ['git version 3.0.1', true],
    ['nonsense', false],
  ])('%s -> %s', (text, ok) => {
    expect(gitIsNewEnough(text)).toBe(ok);
  });
});
