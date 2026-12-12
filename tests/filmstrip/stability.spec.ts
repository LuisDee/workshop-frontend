import { readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { filmstrip } from '../../scripts/filmstrip.mjs';

test('two filmstrip runs give byte-identical contact sheets', async () => {
  test.setTimeout(240_000);
  const base = await mkdtemp(path.join(os.tmpdir(), 'filmstrip-'));
  const first = await filmstrip({
    outDir: path.join(base, 'a'),
    build: false,
  });
  const second = await filmstrip({
    outDir: path.join(base, 'b'),
    build: false,
  });
  expect(first.length).toBeGreaterThanOrEqual(2);
  expect(second.map((file) => path.basename(file))).toEqual(
    first.map((file) => path.basename(file)),
  );
  for (const [index, file] of first.entries()) {
    const a = await readFile(file);
    const b = await readFile(second[index] ?? '');
    expect(a.length).toBeGreaterThan(1000);
    expect(b.equals(a), `${path.basename(file)} differs between runs`).toBe(
      true,
    );
  }
});
