import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { GATES } from '../../scripts/gates.mjs';
import {
  browserDecision,
  touchesBrowser,
} from '../../scripts/lib/browser-change.mjs';

const root = path.resolve('.');
const gatesScript = path.join(root, 'scripts', 'gates.mjs');

const skipping: string[][] = [
  ['docs/handover/ci.md'],
  ['README.md', 'evidence/2.37/run.txt'],
  ['scripts/stripe-sync.mjs'],
  ['src/record/ingest.ts'],
  ['docs/a.md'],
  ['README.md'],
  ['src/email/render.ts', 'tests/unit/plan.test.ts'],
  ['tests/email/catcher.test.ts', 'src/scheduled.ts'],
];

test.each(skipping)(
  'a pull request that changes only %s skips the browsers',
  (...files) => {
    expect(touchesBrowser(files)).toBe(false);
    const decision = browserDecision('pull_request', files);
    expect(decision.run).toBe(false);
    expect(decision.reason).toMatch(/no changed file is one a browser sees/);
  },
);

const running: string[][] = [
  ['src/pages/index.astro'],
  ['src/content/site.json'],
  ['package-lock.json'],
  ['.github/workflows/ci.yml'],
  ['tests/e2e/a.spec.ts'],
  ['tests/e2e/notes.md'],
  ['public/a.md'],
  ['public/x/y.md'],
  ['src/record/ledger.ts'],
  ['src/record/row.ts'],
  ['scripts/gates.mjs'],
  ['scripts/lib/slots.mjs'],
  ['scripts/phones.mjs'],
  ['scripts/scratch-tmp.mjs'],
  ['src/stripe/desired.ts'],
  ['tests/sandbox/sandbox.spec.ts'],
  ['src/content/workshops/a.md'],
  ['.claude/skills/verify-workshop/features/a.md'],
  ['some/unknown/file.bin'],
];

test.each(running)(
  'a pull request that changes %s runs the browsers',
  (file) => {
    expect(touchesBrowser([file])).toBe(true);
    expect(browserDecision('pull_request', [file])).toEqual({
      run: true,
      reason: `${file} can change what a browser sees`,
    });
  },
);

test('one browser file among docs makes the pull request run, and the reason names it', () => {
  const decision = browserDecision('pull_request', [
    'docs/a.md',
    'src/styles/global.css',
    'scripts/x.mjs',
  ]);
  expect(decision.run).toBe(true);
  expect(decision.reason).toContain('src/styles/global.css');
});

test('an empty or missing list of changed files runs the browsers', () => {
  expect(touchesBrowser([])).toBe(true);
  expect(touchesBrowser(null)).toBe(true);
  expect(browserDecision('pull_request', []).run).toBe(true);
  expect(browserDecision('pull_request', null).run).toBe(true);
});

test.each(['push', 'schedule', 'workflow_dispatch', undefined])(
  'a docs-only change on %s still runs the browsers',
  (event) => {
    const decision = browserDecision(event, ['docs/handover/ci.md']);
    expect(decision.run).toBe(true);
    expect(decision.reason).toMatch(/not a pull request/);
  },
);

const nodeBin = path.dirname(process.execPath);
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
    cwd,
    stdio: 'pipe',
  });

function repoWith(file: string) {
  const dir = mkdtempSync(path.join(tmpdir(), 'browser-change-'));
  git(dir, 'init', '-q', '-b', 'main');
  writeFileSync(path.join(dir, 'README.md'), 'base\n');
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', 'base');
  git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  git(dir, 'checkout', '-q', '-b', 'topic');
  mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  writeFileSync(path.join(dir, file), 'x\n');
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', `add ${file}`);
  return dir;
}

function gates(cwd: string, event: string, ...args: string[]) {
  return execFileSync(process.execPath, [gatesScript, ...args], {
    cwd,
    encoding: 'utf8',
    env: {
      PATH: `${nodeBin}:/usr/bin:/bin`,
      HOME: homedir(),
      GATES_BASE: 'origin/main',
      GATES_EVENT: event,
    },
  }).trim();
}

const scriptsOnly = repoWith('scripts/stripe-sync.mjs');

test('has-work says false for every browser gate on a scripts-only pull request', () => {
  for (const name of ['lighthouse', 'check-the-phones', 'sabotage']) {
    expect(gates(scriptsOnly, 'pull_request', 'has-work', name)).toBe('false');
  }
  expect(gates(scriptsOnly, 'pull_request', 'why', 'lighthouse')).toBe(
    'SKIP no changed file is one a browser sees',
  );
});

test('has-work still says true for the unit half and for gates that are not browser gates', () => {
  expect(gates(scriptsOnly, 'pull_request', 'has-work', 'test')).toBe('true');
  expect(gates(scriptsOnly, 'pull_request', 'has-work', 'lint')).toBe('true');
});

test('has-work says true for the browser gates on a push with the same change', () => {
  for (const name of ['lighthouse', 'check-the-phones', 'sabotage', 'test']) {
    expect(gates(scriptsOnly, 'push', 'has-work', name)).toBe('true');
  }
});

test('has-work says true for lighthouse when the pull request changes a driver script', () => {
  const dir = repoWith('scripts/lighthouse.mjs');
  expect(gates(dir, 'pull_request', 'has-work', 'lighthouse')).toBe('true');
});

interface Row {
  name: string;
  script: string;
  shard?: string;
}
const matrixRows = (cwd: string, event: string) =>
  (JSON.parse(gates(cwd, event, 'matrix')) as { include: Row[] }).include;

test('the matrix runs only the unit tests for the test gate on a docs-only pull request', () => {
  const docsOnly = repoWith('docs/handover/a.md');
  const rows = matrixRows(docsOnly, 'pull_request');
  const testRows = rows.filter((row) => row.name === 'test');
  expect(testRows.map((row) => row.script)).toEqual(['test:unit']);
  expect(testRows[0]?.shard).toBeUndefined();
  expect(rows.find((row) => row.name === 'lighthouse')?.script).toBe(
    'lighthouse',
  );
}, 30_000);

test('the matrix runs the full test script in three shards on a push and on a pull request that changes a page', () => {
  const docsOnly = repoWith('docs/handover/a.md');
  const page = repoWith('src/pages/index.astro');
  for (const rows of [
    matrixRows(docsOnly, 'push'),
    matrixRows(page, 'pull_request'),
  ]) {
    const testRows = rows.filter((row) => row.name === 'test');
    expect(testRows.map((row) => row.shard)).toEqual(['1/3', '2/3', '3/3']);
    expect(testRows.map((row) => row.script)).toEqual(
      Array(3).fill('test:gate'),
    );
  }
}, 30_000);

test('every withoutBrowser value is skip or a script in package.json', () => {
  const { scripts } = JSON.parse(
    readFileSync(path.join(root, 'package.json'), 'utf8'),
  ) as { scripts: Record<string, string> };
  const values = GATES.flatMap((gate) =>
    gate.withoutBrowser === undefined ? [] : [gate.withoutBrowser],
  );
  expect(values.length).toBeGreaterThan(0);
  for (const value of values) {
    expect(value === 'skip' || value in scripts).toBe(true);
  }
});

test('the browser gates declare what they do without a browser', () => {
  const byName = Object.fromEntries(
    GATES.map((gate) => [gate.name, gate.withoutBrowser]),
  );
  expect(byName).toMatchObject({
    'check-the-phones': 'skip',
    lighthouse: 'skip',
    sabotage: 'skip',
    test: 'test:unit',
  });
});

const IMPORT = /(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g;
const SUFFIXES = ['', '.ts', '.astro', '.mjs', '/index.ts'];

const resolveImport = (from: string, spec: string): string | null => {
  if (!spec.startsWith('.')) return null;
  const base = path.join(path.dirname(from), spec);
  for (const suffix of SUFFIXES) {
    const file = base + suffix;
    if (existsSync(file) && statSync(file).isFile()) {
      return path.relative('.', file);
    }
  }
  return null;
};

const filesUnder = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? filesUnder(path.join(dir, entry.name))
      : [path.join(dir, entry.name)],
  );

const reachedFrom = (roots: string[]): string[] => {
  const seen = new Set<string>();
  const queue = [...roots];
  for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
    if (seen.has(file) || !/\.(ts|astro|mjs)$/.test(file)) continue;
    seen.add(file);
    for (const match of readFileSync(file, 'utf8').matchAll(IMPORT)) {
      const target = resolveImport(file, match[1] ?? '');
      if (target !== null) queue.push(target);
    }
  }
  return [...seen].sort();
};

const pages = filesUnder('src/pages');
const rendered = pages.filter((page) => !page.startsWith('src/pages/api/'));
const underPlatform = (file: string) => /^src\/(record|email)\//.test(file);

test('the door-list page reaches record files, so they run the browsers', () => {
  const reached = reachedFrom([
    'src/pages/admin/door-list.astro',
    ...rendered,
  ]).filter(underPlatform);
  expect(reached.length).toBeGreaterThan(0);
  expect(reached.filter((file) => !touchesBrowser([file]))).toEqual([]);
});

test('no page a browser renders reaches src/email', () => {
  const reached = reachedFrom(rendered);
  expect(reached.filter((file) => file.startsWith('src/email/'))).toEqual([]);
});

test('a record file only the api routes reach still skips the browsers', () => {
  expect(touchesBrowser(['src/record/ingest.ts'])).toBe(false);
});
