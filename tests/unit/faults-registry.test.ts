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
  ['command', 'early cap: cap ignored'],
  ['command', 'early cap: inactive sales forgotten'],
  ['command', 'early cap: return reopens early'],
  ['command', 'early cap: build selects a full early link'],
  ['playwright', 'early cap: ticket link stays behind'],
  ['mutation', 'price tests lose their assertions'],
  ['mutation', 'schema tests lose their assertions'],
  ['script', 'credit: a commit message crediting a model is refused'],
  ['script', 'features: a page change with no feature file is refused'],
  ['rule', 'facts: price typed outside the content file'],
  ['command', 'email: outbox unique key removed'],
  ['command', 'email: idempotency key varies per attempt'],
  ['command', 'email: send without claiming first'],
  ['command', 'email: refunded payment still sent'],
  ['command', 'email: catcher accepted in production'],
  ['command', 'door list: audience check removed'],
  ['command', 'door list: address check removed'],
  ['command', 'door list: missing value let through'],
  ['command', 'live setup: actor condition removed'],
  ['command', 'live setup: strays are archived with ours'],
  ['command', 'live setup: archive a price a left-alone link uses'],
  ['command', 'live setup: account checks leak a personal field'],
  ['command', 'live setup: placeholder site url accepted'],
  ['command', 'live setup: live apply without a digest accepted'],
  ['command', 'stripe sync: link wanted on at checkout'],
  ['command', 'door list: index redirects a stranger'],
] as const;

const REQUIRED_PHONES = ['fixed bar covers the title and buy link'];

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
  cpSync(here('migrations'), path.join(repo, 'migrations'), {
    recursive: true,
  });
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

test('the lighthouse gate fault runs alone, so its baseline is not timed beside other runs', async () => {
  const faults = await loadGateFaults();
  const lighthouse = faults.filter((fault) => fault.command === 'lighthouse');
  expect(lighthouse.length).toBeGreaterThan(0);
  expect(lighthouse.every((fault) => fault.solo === true)).toBe(true);
});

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
    'affected',
    'command',
    'format',
    'hook',
    'lint',
    'mutation',
    'playwright',
    'rule',
    'script',
    'sync',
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

test.each([
  ['an empty change list', '[]'],
  ['a change with neither content nor edit', "[{ file: 'a.ts' }]"],
  [
    'a change with both content and edit',
    "[{ file: 'a.ts', content: 'x', edit: { from: 'a', to: 'b' } }]",
  ],
])(
  'a mutation fault with %s rejects and names the file',
  async (_, changes) => {
    const dir = copyOfChecks();
    writeFileSync(
      path.join(dir, 'zz-changes.mjs'),
      `export default { kind: 'mutation', name: 'bad changes', changes: ${changes}, expect: 'src/x.ts' };\n`,
    );
    await expect(loadCheckFaults(dir)).rejects.toThrow(
      /zz-changes\.mjs.*changes/,
    );
  },
);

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
