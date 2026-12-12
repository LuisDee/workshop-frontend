import { readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { test, expect } from '../e2e/fixtures';
import { filmstrip } from '../../scripts/filmstrip.mjs';

test('two filmstrip runs give byte-identical contact sheets', async ({
  baseURL,
}) => {
  const base = await mkdtemp(path.join(os.tmpdir(), 'filmstrip-'));
  try {
    const first = await filmstrip({
      outDir: path.join(base, 'a'),
      origin: baseURL ?? '',
    });
    const second = await filmstrip({
      outDir: path.join(base, 'b'),
      origin: baseURL ?? '',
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
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});
