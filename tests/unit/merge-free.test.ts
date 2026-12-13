import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { GATES_DIR } from '../../scripts/gates.mjs';
import { CHECK_FAULTS_DIR } from '../../scripts/lib/fault-registry.mjs';
import { loadCheckFaults } from '../../scripts/lib/fault-registry.mjs';
import { loadRegistry } from '../../scripts/lib/registry.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const BLOCKS_DIR = fileURLToPath(
  new URL('../../eslint/blocks', import.meta.url),
);

const GATES_PATH = 'scripts/gates';
const CHECKS_PATH = 'scripts/faults/checks';
const BLOCKS_PATH = 'eslint/blocks';

function git(dir: string, ...args: string[]) {
  const result = spawnSync(
    'git',
    ['-c', 'user.name=proof', '-c', 'user.email=proof@example.com', ...args],
    { cwd: dir, encoding: 'utf8' },
  );
  return {
    status: result.status,
    output: `${result.stdout}${result.stderr}`,
    stdout: result.stdout,
  };
}

function write(dir: string, file: string, text: string) {
  mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  writeFileSync(path.join(dir, file), text);
}

/** The three files one branch adds: a gate, a seeded fault and a lint block. */
function addThree(dir: string, who: string) {
  const added = [
    `${GATES_PATH}/95-proof-${who}.mjs`,
    `${CHECKS_PATH}/proof-${who}.mjs`,
    `${BLOCKS_PATH}/95-proof-${who}.mjs`,
  ];
  write(
    dir,
    added[0] ?? '',
    `export default { name: 'proof-${who}', script: 'proof-${who}' };\n`,
  );
  write(
    dir,
    added[1] ?? '',
    `export default {\n  kind: 'hook',\n  name: 'proof ${who}',\n  message: 'feat(page): add hero\\n',\n  exit: 0,\n};\n`,
  );
  write(
    dir,
    added[2] ?? '',
    `export default { files: ['**/proof-${who}/**'], rules: {} };\n`,
  );
  git(dir, 'add', '-A');
  expect(git(dir, 'commit', '-q', '-m', `add ${who}`).status).toBe(0);
  return added;
}

test('two branches that each add a gate, a fault and a lint block merge with no conflict', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'merge-free-'));
  cpSync(GATES_DIR, path.join(dir, GATES_PATH), { recursive: true });
  cpSync(path.dirname(CHECK_FAULTS_DIR), path.join(dir, 'scripts/faults'), {
    recursive: true,
  });
  cpSync(BLOCKS_DIR, path.join(dir, BLOCKS_PATH), { recursive: true });
  // What the real files import, so the merged folders load on their own.
  for (const shared of [
    'scripts/lib',
    'eslint/shared.mjs',
    'src/content/workshops',
  ]) {
    cpSync(path.join(ROOT, shared), path.join(dir, shared), {
      recursive: true,
    });
  }
  expect(git(dir, 'init', '-q', '-b', 'main').status).toBe(0);
  git(dir, 'add', '-A');
  expect(git(dir, 'commit', '-q', '-m', 'base').status).toBe(0);

  const added: Record<string, string[]> = {};
  for (const who of ['alpha', 'beta']) {
    expect(git(dir, 'checkout', '-q', '-b', who, 'main').status).toBe(0);
    added[who] = addThree(dir, who);
    const changed = git(dir, 'diff', '--name-only', 'main', who)
      .stdout.split('\n')
      .filter((line) => line !== '');
    expect(changed.sort()).toEqual([...(added[who] ?? [])].sort());
  }

  expect(git(dir, 'checkout', '-q', 'main').status).toBe(0);
  const first = git(dir, 'merge', '--no-ff', '-m', 'merge alpha', 'alpha');
  expect(first.output).not.toMatch(/conflict/i);
  expect(first.status).toBe(0);
  const second = git(dir, 'merge', '--no-ff', '-m', 'merge beta', 'beta');
  expect(second.output).not.toMatch(/conflict/i);
  expect(second.status).toBe(0);

  const gates = await loadRegistry<{ name: string }>(
    path.join(dir, GATES_PATH),
    { label: 'gate' },
  );
  const faults = await loadCheckFaults(path.join(dir, CHECKS_PATH));
  const blocks = await loadRegistry<
    { files?: string[] } | { files?: string[] }[]
  >(path.join(dir, BLOCKS_PATH), { label: 'block' });
  for (const who of ['alpha', 'beta']) {
    expect(gates.map((gate) => gate.name)).toContain(`proof-${who}`);
    expect(faults.map((fault) => fault.name)).toContain(`proof ${who}`);
    expect(blocks.flat().flatMap((block) => block.files ?? [])).toContain(
      `**/proof-${who}/**`,
    );
  }
  const names = gates.map((gate) => gate.name);
  expect(names.indexOf('proof-alpha')).toBeLessThan(
    names.indexOf('proof-beta'),
  );
  expect(names.indexOf('proof-alpha')).toBe(names.length - 2);
  expect(names.indexOf('proof-beta')).toBe(names.length - 1);
}, 60_000);
