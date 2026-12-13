import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { GATES } from '../../scripts/gates.mjs';
import { selectGates } from '../../scripts/lib/affected.mjs';

const SINCE = 'abc1234';

function ran(files: string[] | null, full = false) {
  return selectGates(GATES, files, { full, since: SINCE })
    .filter((row) => row.run)
    .map((row) => row.gate.name);
}

const ALL = GATES.map((gate) => gate.name);
const needsBrowser = (setup: string | undefined) =>
  /playwright|ffmpeg|chromium/.test(setup ?? '');

describe('a content sentence change', () => {
  const names = ran(['src/content/site.json']);

  test('skips lint, mutation-changed and flake', () => {
    expect(names).not.toContain('lint');
    expect(names).not.toContain('mutation-changed');
    expect(names).not.toContain('flake');
  });

  test('runs the gates that read content', () => {
    expect(names).toEqual(
      expect.arrayContaining(['build', 'test', 'typecheck', 'format']),
    );
  });

  test('says why every skipped gate was skipped', () => {
    const skipped = selectGates(GATES, ['src/content/site.json'], {
      full: false,
      since: SINCE,
    }).filter((row) => !row.run);
    expect(skipped.length).toBeGreaterThan(0);
    for (const row of skipped) {
      expect(row.reason).toBe(`SKIP unchanged since ${SINCE}`);
    }
  });
});

test('a workshop file is read by lint because the facts rule parses it', () => {
  expect(ran(['src/content/workshops/a.json'])).toContain('lint');
});

test.each([
  'package-lock.json',
  'package.json',
  'astro.config.mjs',
  'tsconfig.json',
  '.gitignore',
  'scripts/x.mjs',
  'scripts/lib/y.mjs',
  'eslint/x.mjs',
  'scripts/gates/99-new.mjs',
  '.github/workflows/ci.yml',
])('%s runs every gate', (file) => {
  expect(ran([file])).toEqual(ALL);
});

test('a gate with no reads always runs', () => {
  const gates = [
    { name: 'always', script: 'a' },
    { name: 'sometimes', script: 's', reads: ['src/**'] },
  ];
  const rows = selectGates(gates, ['src/content/site.json'], {
    full: false,
    since: SINCE,
  });
  expect(rows.map((row) => row.run)).toEqual([true, true]);
  const docs = selectGates(gates, ['PLAN.md'], { full: false, since: SINCE });
  expect(docs.map((row) => row.run)).toEqual([true, false]);
});

test('commit-credit and audit declare no reads', () => {
  for (const name of ['commit-credit', 'audit']) {
    expect(GATES.find((gate) => gate.name === name)?.reads).toBeUndefined();
  }
});

test('a file under a brand new folder runs every gate', () => {
  expect(ran(['brand-new-folder/a.ts'])).toEqual(ALL);
  expect(ran(['src/content/site.json', 'brand-new-folder/a.ts'])).toEqual(ALL);
});

test('full runs every gate whatever changed', () => {
  expect(ran([], true)).toEqual(ALL);
  expect(ran(['PLAN.md'], true)).toEqual(ALL);
});

test('a diff that could not be computed runs every gate', () => {
  expect(ran(null)).toEqual(ALL);
});

test.each(['PLAN.md', 'docs/decisions/x.md', 'README.md', 'docs/a/b.png'])(
  '%s starts no gate that installs a browser or ffmpeg',
  (file) => {
    const started = ran([file]).map((name) =>
      GATES.find((g) => g.name === name),
    );
    expect(started.filter((gate) => needsBrowser(gate?.setup))).toEqual([]);
  },
);

test('a docs change still runs the gates that need nothing installed', () => {
  expect(ran(['PLAN.md'])).toEqual(
    expect.arrayContaining(['commit-credit', 'audit', 'secret-scan']),
  );
});

test('a skill file is not docs and is read by a gate', () => {
  const names = ran(['.claude/skills/x/SKILL.md']);
  expect(names).toEqual(expect.arrayContaining(['lint', 'features']));
  expect(names).not.toEqual(ALL);
});

test('a skills folder markdown file starts a browser gate', () => {
  const started = ran(['.claude/skills/x/SKILL.md']).map((name) =>
    GATES.find((gate) => gate.name === name),
  );
  expect(started.some((gate) => needsBrowser(gate?.setup))).toBe(true);
});

test('an evidence file written by verify does not run every gate', () => {
  expect(ran(['evidence/verify.json'])).not.toEqual(ALL);
});

test('src/lib reaches mutation-changed and tests reach flake', () => {
  expect(ran(['src/lib/clamp.ts'])).toContain('mutation-changed');
  expect(ran(['tests/unit/a.test.ts'])).toContain('flake');
  expect(ran(['tests/unit/a.test.ts'])).not.toContain('mutation-changed');
});

const root = path.resolve('.');
const nodeBin = path.dirname(process.execPath);

function git(cwd: string, ...args: string[]) {
  return execFileSync(
    'git',
    ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args],
    { cwd, stdio: 'pipe', encoding: 'utf8' },
  ).trim();
}

function gates(
  cwd: string,
  command: string,
  name: string,
  env: Record<string, string> = {},
) {
  return execFileSync(
    process.execPath,
    [path.join(root, 'scripts', 'gates.mjs'), command, name],
    {
      cwd,
      encoding: 'utf8',
      env: {
        PATH: `${nodeBin}:/usr/bin:/bin`,
        HOME: homedir(),
        GATES_BASE: 'origin/main',
        ...env,
      },
    },
  ).trim();
}

function repoWithBase() {
  const dir = mkdtempSync(path.join(tmpdir(), 'affected-'));
  git(dir, 'init', '-q', '-b', 'main');
  writeFileSync(path.join(dir, 'README.md'), 'base\n');
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', 'base');
  git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  git(dir, 'checkout', '-q', '-b', 'topic');
  return dir;
}

function write(dir: string, file: string) {
  mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  writeFileSync(path.join(dir, file), 'x\n');
}

describe('has-work and why in a temp repository', () => {
  test('a committed content change skips lint and runs build', () => {
    const dir = repoWithBase();
    write(dir, 'src/content/site.json');
    git(dir, 'add', '.');
    git(dir, 'commit', '-q', '-m', 'content');
    expect(gates(dir, 'has-work', 'lint')).toBe('false');
    expect(gates(dir, 'has-work', 'build')).toBe('true');
    expect(gates(dir, 'has-work', 'flake')).toBe('false');
  }, 30_000);

  test('uncommitted and untracked work counts', () => {
    const dir = repoWithBase();
    write(dir, 'tests/unit/new.test.ts');
    expect(gates(dir, 'has-work', 'flake')).toBe('true');
    git(dir, 'add', '.');
    expect(gates(dir, 'has-work', 'flake')).toBe('true');
    write(dir, 'README.md');
    expect(gates(dir, 'has-work', 'build')).toBe('false');
  }, 30_000);

  test('why prints the skip line with the short merge base', () => {
    const dir = repoWithBase();
    write(dir, 'PLAN.md');
    const sha = git(dir, 'rev-parse', '--short', 'origin/main');
    expect(gates(dir, 'why', 'build')).toBe(`SKIP unchanged since ${sha}`);
    expect(gates(dir, 'why', 'audit')).toMatch(/^RUN /);
  }, 30_000);

  test('a changed lockfile runs every gate', () => {
    const dir = repoWithBase();
    write(dir, 'package-lock.json');
    expect(gates(dir, 'has-work', 'lint')).toBe('true');
    expect(gates(dir, 'has-work', 'flake')).toBe('true');
  }, 30_000);

  test('GATES_FULL runs every gate', () => {
    const dir = repoWithBase();
    expect(gates(dir, 'has-work', 'flake')).toBe('false');
    expect(gates(dir, 'has-work', 'flake', { GATES_FULL: '1' })).toBe('true');
  }, 30_000);

  test('a base that does not exist runs every gate', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'affected-'));
    expect(gates(dir, 'has-work', 'flake')).toBe('true');
  });
});
