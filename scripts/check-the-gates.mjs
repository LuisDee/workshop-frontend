import { spawnSync } from 'node:child_process';
import {
  appendFile,
  cp,
  mkdtemp,
  readFile,
  rm,
  symlink,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { fanout, limiter, runSolo } from './lib/fanout.mjs';
import { loadGateFaults, loadPhoneFaults } from './lib/fault-registry.mjs';
import { shardFromEnv, shardOfFiles } from './lib/flake.mjs';
import { phoneUnits } from './lib/phone-units.mjs';
import { commitAll, git, put, replaceIn } from './lib/gate-seeds.mjs';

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

/** @typedef {import('./lib/fault-registry.mjs').GateFault} Fault */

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

/** @type {Record<string, (() => Promise<Fault[]>) | undefined>} */
const GROUPS = { gates: loadGateFaults, phones: loadPhoneFaults };
const group = process.argv[2] ?? '';
const load = Object.hasOwn(GROUPS, group) ? GROUPS[group] : undefined;
if (load === undefined) {
  console.error(
    `usage: check-the-gates.mjs <${Object.keys(GROUPS).join('|')}>`,
  );
  process.exit(2);
}

const loaded = await load();
const units = group === 'phones' ? phoneUnits(loaded) : loaded;
const shard = shardFromEnv(process.env.GATE_SHARD);
const faults =
  group === 'phones' && shard !== null ? shardOfFiles(units, shard) : units;
const outcome = { failed: false };
const started = performance.now();
const limit = limiter(fanout(4));
await runSolo(
  faults,
  (fault) => fault.solo === true,
  limit,
  async (fault) => {
    const unitStarted = performance.now();
    const { status, ok, note } = await check(fault);
    const seconds = Math.round((performance.now() - unitStarted) / 1000);
    outcome.failed ||= !ok;
    const suffix = note === '' ? '' : ` (${note})`;
    console.log(
      `${ok ? 'PASS' : 'FAIL'}  ${fault.name}  npm run ${fault.command}  exit ${String(status)} in ${String(seconds)}s${suffix}`,
    );
  },
);
console.log(
  `check-the-gates took ${String(Math.round((performance.now() - started) / 1000))}s`,
);

process.exit(outcome.failed ? 1 : 0);
