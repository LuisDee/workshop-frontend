import { spawnSync } from 'node:child_process';
import {
  appendFile,
  cp,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const skipped = new Set([
  'node_modules',
  'dist',
  '.git',
  '.astro',
  'evidence',
  '.stryker-tmp',
  '.playwright-mcp',
  '.lighthouseci',
  'test-results',
]);
const CONCURRENCY = 4;

/**
 * @typedef {{
 *   name: string;
 *   command: string;
 *   env?: Record<string, string>;
 *   git?: boolean;
 *   clean?: (dir: string) => Promise<void>;
 * } & (
 *   | { file: string; content: string; edit?: undefined; seed?: undefined }
 *   | { file: string; content?: undefined; edit: { from: string; to: string }; seed?: undefined }
 *   | { file?: undefined; content?: undefined; edit?: undefined; seed: (dir: string) => Promise<void> }
 * )} Fault
 */

/**
 * @param {string} dir
 * @param {string[]} args
 */
function git(dir, args) {
  const result = spawnSync(
    'git',
    ['-c', 'user.name=seeded', '-c', 'user.email=seeded@example.com', ...args],
    { cwd: dir, encoding: 'utf8' },
  );
  if (result.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
  }
}

/**
 * @param {string} dir
 * @param {string} file
 * @param {string} content
 */
async function put(dir, file, content) {
  await mkdir(path.dirname(path.join(dir, file)), { recursive: true });
  await writeFile(path.join(dir, file), content);
}

/**
 * @param {string} dir
 * @param {string} file
 * @param {string} from
 * @param {string} to
 */
async function replaceIn(dir, file, from, to) {
  const original = await readFile(path.join(dir, file), 'utf8');
  if (!original.includes(from)) throw new Error(`${file}: edit target missing`);
  await writeFile(path.join(dir, file), original.replace(from, to));
}

/** @param {string} dir */
function commitAll(dir) {
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-q', '-m', 'clean change']);
}

/**
 * @param {string} body
 * @param {string} [imports]
 */
const pw = (body, imports = "import { test, expect } from './fixtures';") =>
  `${imports}\n\n${body}\n`;

const BAND = `export function band(value: number): 'low' | 'mid' | 'high' {
  if (value < 10) return 'low';
  if (value < 20) return 'mid';
  return 'high';
}
`;

const STRONG_BAND_TEST = `import { expect, test } from 'vitest';
import { band } from '../../src/lib/band';

test('band names the range a value falls in', () => {
  expect(band(9)).toBe('low');
  expect(band(10)).toBe('mid');
  expect(band(19)).toBe('mid');
  expect(band(20)).toBe('high');
});
`;

const WEAK_BAND_TEST = `import { expect, test } from 'vitest';
import { band } from '../../src/lib/band';

test('band names the range a value falls in', () => {
  expect(band(5)).toBe('low');
});
`;

/** @param {boolean} fails */
const flakySpec = (fails) =>
  pw(
    `test('seeded', async ({ page }, testInfo) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();${
    fails ? '\n  expect(testInfo.repeatEachIndex % 5).not.toBe(4);' : ''
  }
});`,
  );

const FLAKY_FILE = 'tests/e2e/seeded-flaky.spec.ts';
const BLOAT_FILE = 'public/seeded-bloat.js';
const BLOAT = `const end = Date.now() + 600;\nwhile (Date.now() < end) {}\n/* ${'x'.repeat(120_000)} */\n`;

/** @type {(text: string) => { packages: Record<string, Record<string, unknown>> }} */
const parseLock = JSON.parse;

/** @type {Fault[]} */
const GATE_FAULTS = [
  {
    name: 'changed src/lib file whose test lets a mutant live',
    command: 'test:mutation:changed',
    git: true,
    clean: async (dir) => {
      await put(dir, 'src/lib/band.ts', BAND);
      await put(dir, 'tests/unit/band.test.ts', STRONG_BAND_TEST);
      commitAll(dir);
    },
    seed: (dir) => put(dir, 'tests/unit/band.test.ts', WEAK_BAND_TEST),
  },
  {
    name: 'spec that fails one run in five',
    command: 'test:flake',
    git: true,
    clean: async (dir) => {
      await put(dir, FLAKY_FILE, flakySpec(false));
      commitAll(dir);
    },
    seed: (dir) => put(dir, FLAKY_FILE, flakySpec(true)),
  },
  {
    name: 'dependency with a known high advisory (needs the npm registry)',
    command: 'audit',
    seed: async (dir) => {
      const lock = await readFile(path.join(dir, 'package-lock.json'), 'utf8');
      const parsed = parseLock(lock);
      const entry = parsed.packages['node_modules/lodash'];
      if (entry === undefined) throw new Error('lodash is not in the lock');
      Object.assign(entry, {
        version: '4.17.20',
        resolved: 'https://registry.npmjs.org/lodash/-/lodash-4.17.20.tgz',
        integrity:
          'sha512-PlhdFcillOINfeV7Ni6oF1TAEayyZBoZ8bcshTHqOYJYlrqzRK5hagpagky5o4HfCzzd1TRkXPMFq6cKk9rGmA==',
      });
      await put(dir, 'package-lock.json', JSON.stringify(parsed, null, 2));
    },
  },
  {
    name: 'page that ships a 120 KB blocking script',
    command: 'lighthouse',
    env: { LHCI_PORT: '4401' },
    seed: async (dir) => {
      await put(dir, BLOAT_FILE, BLOAT);
      await replaceIn(
        dir,
        'src/layouts/Layout.astro',
        '</head>',
        '<script is:inline src="/seeded-bloat.js"></script>\n  </head>',
      );
    },
  },
];

/** @type {Fault[]} */
const PHONE_FAULTS = [
  {
    name: 'fixed bar covers the title and buy link',
    file: 'src/layouts/Layout.astro',
    edit: {
      from: '<main id="main" tabindex="-1">',
      to: '<main id="main" tabindex="-1">\n      <div style="position:fixed;top:0;left:0;right:0;height:100vh;z-index:9"></div>',
    },
    command: 'test:e2e',
  },
  {
    name: 'phone-iphone-17 switches from WebKit to Chromium',
    file: 'playwright.config.ts',
    edit: {
      from: "use: { ...device, browserName: 'webkit' as const },",
      to: "use: { ...device, browserName: 'chromium' as const },",
    },
    command: 'test:e2e -- --project=phone-iphone-17',
  },
  {
    name: 'title overflows sideways on a 360 wide Chromium phone',
    file: 'src/layouts/Layout.astro',
    edit: {
      from: '<style is:global>',
      to: '<style is:global>\n      @media (max-width: 500px) {\n        main > h1 {\n          min-width: 600px;\n        }\n      }',
    },
    command: 'test:e2e -- --project=phone-galaxy-s24',
  },
];

/**
 * @param {string} dir
 * @param {string} command
 * @param {Record<string, string>} [env]
 */
function run(dir, command, env = {}) {
  const result = spawnSync('npm', ['run', ...command.split(' ')], {
    cwd: dir,
    encoding: 'utf8',
    env: { ...process.env, CI: '1', GATES_BASE: 'origin/main', ...env },
    maxBuffer: 64 * 1024 * 1024,
  });
  return {
    status: result.status ?? 1,
    output: `${result.stdout}${result.stderr}`,
  };
}

/** @param {string} dir */
async function copyRepo(dir) {
  await cp(root, dir, {
    recursive: true,
    filter: (source) => !skipped.has(path.basename(source)),
  });
  await symlink(
    path.join(root, 'node_modules'),
    path.join(dir, 'node_modules'),
  );
}

/** @param {string} dir */
async function makeBaseBranch(dir) {
  git(dir, ['init', '-q', '-b', 'main']);
  // .gitignore's `node_modules/` does not match the symlink.
  await appendFile(path.join(dir, '.git', 'info', 'exclude'), 'node_modules\n');
  commitAll(dir);
  git(dir, ['update-ref', 'refs/remotes/origin/main', 'HEAD']);
  git(dir, ['checkout', '-q', '-b', 'seeded']);
}

/** @param {Fault} fault */

/** @param {Fault} fault */
async function check(fault) {
  const dir = await mkdtemp(path.join(tmpdir(), 'check-the-checks-'));
  try {
    await copyRepo(dir);
    if (fault.git === true) await makeBaseBranch(dir);
    await fault.clean?.(dir);

    const baseline = run(dir, fault.command, fault.env);
    if (baseline.status !== 0) {
      return {
        status: baseline.status,
        ok: false,
        note: 'baseline already fails',
      };
    }

    if (fault.seed !== undefined) {
      await fault.seed(dir);
    } else if (fault.edit === undefined) {
      await put(dir, fault.file, fault.content);
    } else {
      const original = await readFile(path.join(dir, fault.file), 'utf8');
      if (!original.includes(fault.edit.from)) {
        return { status: 1, ok: false, note: 'edit target not found' };
      }
      await replaceIn(dir, fault.file, fault.edit.from, fault.edit.to);
    }
    const seeded = run(dir, fault.command, fault.env);
    return { status: seeded.status, ok: seeded.status !== 0, note: '' };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/**
 * @template T, R
 * @param {readonly T[]} items
 * @param {number} limit
 * @param {(item: T) => Promise<R>} task
 * @param {(item: T, result: R) => void} done
 */
async function pool(items, limit, task, done) {
  const queue = [...items];
  const worker = async () => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) {
      done(item, await task(item));
    }
  };
  await Promise.all(Array.from({ length: limit }, worker));
}

/** @type {Record<string, Fault[] | undefined>} */
const GROUPS = { gates: GATE_FAULTS, phones: PHONE_FAULTS };
const group = process.argv[2] ?? '';
const faults = Object.hasOwn(GROUPS, group) ? GROUPS[group] : undefined;
if (faults === undefined) {
  console.error(
    `usage: check-the-gates.mjs <${Object.keys(GROUPS).join('|')}>`,
  );
  process.exit(2);
}

const outcome = { failed: false };
const started = performance.now();
await pool(faults, CONCURRENCY, check, (fault, { status, ok, note }) => {
  outcome.failed ||= !ok;
  const suffix = note === '' ? '' : ` (${note})`;
  console.log(
    `${ok ? 'PASS' : 'FAIL'}  ${fault.name}  npm run ${fault.command}  exit ${String(status)}${suffix}`,
  );
});
console.log(
  `check-the-gates took ${String(Math.round((performance.now() - started) / 1000))}s`,
);

process.exit(outcome.failed ? 1 : 0);
