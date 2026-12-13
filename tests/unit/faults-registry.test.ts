import { cpSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import {
  CHECK_FAULTS_DIR,
  GATE_FAULTS_DIR,
  PHONE_FAULTS_DIR,
  loadCheckFaults,
  loadGateFaults,
  loadPhoneFaults,
} from '../../scripts/lib/fault-registry.mjs';

const REQUIRED_CHECKS = [
  ['mutation', 'price test loses its assertion'],
  ['mutation', 'schema tests lose their assertions'],
  ['script', 'credit: a commit message crediting a model is refused'],
  ['script', 'features: a page change with no feature file is refused'],
  ['rule', 'facts: price typed outside the content file'],
] as const;

const REQUIRED_PHONES = ['fixed bar covers the title and buy link'];

/** A throwaway tree shaped like the repo, so the fault files' own imports resolve. */
function copyOfChecks() {
  const repo = mkdtempSync(path.join(tmpdir(), 'faults-registry-'));
  const here = (...parts: string[]) =>
    path.join(path.dirname(CHECK_FAULTS_DIR), '..', '..', ...parts);
  cpSync(CHECK_FAULTS_DIR, path.join(repo, 'scripts/faults/checks'), {
    recursive: true,
  });
  cpSync(here('scripts/lib'), path.join(repo, 'scripts/lib'), {
    recursive: true,
  });
  cpSync(
    here('src/content/workshops'),
    path.join(repo, 'src/content/workshops'),
    { recursive: true },
  );
  return path.join(repo, 'scripts/faults/checks');
}

test('the three fault folders load and every name in each is unique', async () => {
  for (const faults of await Promise.all([
    loadCheckFaults(),
    loadGateFaults(),
    loadPhoneFaults(),
  ])) {
    const names = faults.map((fault) => fault.name);
    expect(faults.length).toBeGreaterThan(0);
    expect(new Set(names).size).toBe(names.length);
  }
});

test.each(REQUIRED_CHECKS)(
  'the %s fault "%s" stays in the check faults',
  async (kind, name) => {
    const faults = await loadCheckFaults();
    expect(
      faults.filter((fault) => fault.kind === kind).map(({ name }) => name),
    ).toContain(name);
  },
);

test.each(REQUIRED_PHONES)(
  'the phone gate fault "%s" stays in the phone faults',
  async (name) => {
    const faults = await loadPhoneFaults();
    expect(faults.map((fault) => fault.name)).toContain(name);
  },
);

test('every kind of check fault has at least one fault', async () => {
  const kinds = new Set((await loadCheckFaults()).map(({ kind }) => kind));
  expect([...kinds].sort()).toEqual([
    'command',
    'format',
    'hook',
    'lint',
    'mutation',
    'rule',
    'script',
    'type',
  ]);
});

test('a fault file with a syntax error rejects and names the file', async () => {
  const dir = copyOfChecks();
  writeFileSync(path.join(dir, 'zz-broken.mjs'), 'export default {;\n');
  await expect(loadCheckFaults(dir)).rejects.toThrow(/zz-broken\.mjs/);
});

test('a fault file with an unknown kind rejects and names the file', async () => {
  const dir = copyOfChecks();
  writeFileSync(
    path.join(dir, 'zz-odd.mjs'),
    "export default { kind: 'odd', name: 'odd fault' };\n",
  );
  await expect(loadCheckFaults(dir)).rejects.toThrow(/zz-odd\.mjs.*odd/);
});

test('a fault file missing a field its kind needs rejects and names the file', async () => {
  const dir = copyOfChecks();
  writeFileSync(
    path.join(dir, 'zz-thin.mjs'),
    "export default { kind: 'lint', name: 'thin fault', file: 'src/x.ts' };\n",
  );
  await expect(loadCheckFaults(dir)).rejects.toThrow(/zz-thin\.mjs.*content/);
});

test('a second fault with the same name rejects and names both files', async () => {
  const dir = copyOfChecks();
  const [first] = await loadCheckFaults();
  writeFileSync(
    path.join(dir, 'zz-copy.mjs'),
    `export default ${JSON.stringify(first)};\n`,
  );
  await expect(loadCheckFaults(dir)).rejects.toThrow(/zz-copy\.mjs/);
});

test('the gate and phone fault folders are separate from the check faults', () => {
  expect(
    new Set([CHECK_FAULTS_DIR, GATE_FAULTS_DIR, PHONE_FAULTS_DIR]).size,
  ).toBe(3);
});
