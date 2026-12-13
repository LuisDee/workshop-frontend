import { spawnSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { readFeatures, renderIndex } from '../../scripts/features-index.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const SCRIPT = path.join(ROOT, 'scripts/features-index.mjs');
const REAL = path.join(ROOT, '.claude/skills/verify-workshop/features');

function folder(files: Record<string, string>) {
  const dir = mkdtempSync(path.join(tmpdir(), 'features-index-'));
  for (const [name, text] of Object.entries(files)) {
    writeFileSync(path.join(dir, name), text);
  }
  return dir;
}

function run(dir: string, ...args: string[]) {
  const result = spawnSync('node', [SCRIPT, ...args, '--dir', dir], {
    encoding: 'utf8',
  });
  return {
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
  };
}

const good = (title: string, summary: string) =>
  `---\nsummary: ${summary}\n---\n\n# ${title}\n\nBody.\n`;

test('prints one line per feature, sorted by file name, README left out', () => {
  const dir = folder({
    'zeta.md': good('Zeta page', 'Covers zeta.'),
    'alpha.md': good('Alpha page', 'Covers alpha.'),
    'README.md': '# Map\n',
  });
  const result = run(dir);
  expect(result.status).toBe(0);
  expect(result.stdout).toBe(
    '- [Alpha page](./alpha.md) Covers alpha.\n- [Zeta page](./zeta.md) Covers zeta.\n',
  );
  const { entries, problems } = readFeatures(dir);
  expect(problems).toEqual([]);
  expect(renderIndex(entries)).toContain('(./zeta.md)');
});

test.each([
  ['has no front matter', '# Title\n\nBody.\n'],
  ['has an empty summary', '---\nsummary:\n---\n\n# Title\n'],
  [
    'has a summary over two lines',
    '---\nsummary: first\n  second\n---\n\n# Title\n',
  ],
  [
    'has a blank line before the continuation',
    '---\nsummary: first\n\n  second\n---\n\n# Title\n',
  ],
  ['has a folded summary', '---\nsummary: >\n  first\n---\n\n# Title\n'],
  ['has no title', '---\nsummary: Covers it.\n---\n\nBody.\n'],
])('--check fails and names the file when it %s', (_name, text) => {
  const dir = folder({ 'ok.md': good('Fine', 'Covers it.'), 'bad.md': text });
  const result = run(dir, '--check');
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('bad.md');
  expect(result.stderr).not.toContain('ok.md');
});

test('--check shows the lines to add when front matter is missing', () => {
  const dir = folder({ 'bad.md': '# Title\n' });
  const result = run(dir, '--check');
  expect(result.stderr).toContain('summary: <one line');
});

test('the real features folder passes --check and lists every feature file', () => {
  const result = spawnSync('node', [SCRIPT, '--check'], { encoding: 'utf8' });
  expect(result.status).toBe(0);
  const files = readdirSync(REAL).filter(
    (name) => name.endsWith('.md') && name !== 'README.md',
  );
  const { entries } = readFeatures(REAL);
  expect(entries.map((item) => item.file)).toEqual(files.sort());
});

function git(dir: string, ...args: string[]) {
  const result = spawnSync(
    'git',
    ['-c', 'user.name=proof', '-c', 'user.email=proof@example.com', ...args],
    { cwd: dir, encoding: 'utf8' },
  );
  return {
    status: result.status,
    output: `${result.stdout}${result.stderr}`,
  };
}

test.each([
  ['alpha', 'beta'],
  ['beta', 'alpha'],
])(
  'two branches that each add a feature file merge with no conflict, %s first',
  (first, second) => {
    const dir = mkdtempSync(path.join(tmpdir(), 'features-merge-'));
    const features = path.join(dir, 'features');
    cpSync(REAL, features, { recursive: true });
    expect(git(dir, 'init', '-q', '-b', 'main').status).toBe(0);
    git(dir, 'add', '-A');
    expect(git(dir, 'commit', '-q', '-m', 'base').status).toBe(0);
    for (const who of ['alpha', 'beta']) {
      expect(git(dir, 'checkout', '-q', '-b', who, 'main').status).toBe(0);
      mkdirSync(features, { recursive: true });
      writeFileSync(
        path.join(features, `${who}.md`),
        good(`Feature ${who}`, `Covers ${who}.`),
      );
      git(dir, 'add', '-A');
      expect(git(dir, 'commit', '-q', '-m', `add ${who}`).status).toBe(0);
    }
    expect(git(dir, 'checkout', '-q', 'main').status).toBe(0);
    for (const who of [first, second]) {
      const merged = git(dir, 'merge', '--no-ff', '-m', `merge ${who}`, who);
      expect(merged.output).not.toMatch(/conflict/i);
      expect(merged.status).toBe(0);
    }
    const { entries, problems } = readFeatures(features);
    expect(problems).toEqual([]);
    const files = entries.map((item) => item.file);
    expect(files).toContain('alpha.md');
    expect(files).toContain('beta.md');
    expect(entries).toHaveLength(readFeatures(REAL).entries.length + 2);
  },
  60_000,
);
