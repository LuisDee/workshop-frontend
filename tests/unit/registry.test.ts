import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { loadRegistry } from '../../scripts/lib/registry.mjs';

function folder(files: Record<string, string>) {
  const dir = mkdtempSync(path.join(tmpdir(), 'registry-'));
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    writeFileSync(path.join(dir, name), text);
  }
  return dir;
}

const entry = (name: string) => `export default { name: '${name}' };\n`;
const options = { label: 'widget' };

test('returns entries sorted by file name, whatever the creation order', async () => {
  const dir = folder({
    '30-c.mjs': entry('c'),
    '10-a.mjs': entry('a'),
    '20-b.mjs': entry('b'),
  });
  expect(await loadRegistry(dir, options)).toEqual([
    { name: 'a' },
    { name: 'b' },
    { name: 'c' },
  ]);
});

test.each(['audit.js', 'README.md', 'sub/20-b.mjs'])(
  'rejects naming %s, so a renamed or misplaced entry is never skipped',
  async (stray) => {
    const dir = folder({ '10-a.mjs': entry('a'), [stray]: 'x' });
    await expect(loadRegistry(dir, options)).rejects.toThrow(
      stray.split('/')[0] ?? '',
    );
  },
);

test('rejects naming the file when it has a syntax error', async () => {
  const dir = folder({
    '10-a.mjs': entry('a'),
    '20-broken.mjs': 'export default {{{',
  });
  await expect(loadRegistry(dir, options)).rejects.toThrow(/20-broken\.mjs/);
});

test('rejects naming the file and the label when there is no default export', async () => {
  const dir = folder({ '10-none.mjs': 'export const x = 1;\n' });
  await expect(loadRegistry(dir, options)).rejects.toThrow(
    /10-none\.mjs.*widget|widget.*10-none\.mjs/,
  );
});

test('rejects naming the file when the check fails', async () => {
  const dir = folder({ '10-a.mjs': entry('a'), '20-b.mjs': entry('b') });
  await expect(
    loadRegistry(dir, {
      ...options,
      check: (value: { name: string }) => {
        if (value.name === 'b') throw new Error('b is not allowed');
      },
    }),
  ).rejects.toThrow(/20-b\.mjs/);
});

test('rejects naming both files when two entries share a name', async () => {
  const dir = folder({ '10-a.mjs': entry('same'), '20-b.mjs': entry('same') });
  const failure = await loadRegistry(dir, options).catch((e: unknown) => e);
  expect(String(failure)).toMatch(/10-a\.mjs/);
  expect(String(failure)).toMatch(/20-b\.mjs/);
});

test('rejects an empty folder', async () => {
  const dir = folder({});
  await expect(loadRegistry(dir, options)).rejects.toThrow(/widget/);
});

test('rejects a folder that does not exist', async () => {
  await expect(
    loadRegistry(path.join(tmpdir(), 'registry-missing-folder'), options),
  ).rejects.toThrow(/widget/);
});
