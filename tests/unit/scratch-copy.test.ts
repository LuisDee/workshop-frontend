import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { makeCopy, removeCopy } from '../../scripts/lib/scratch-copy.mjs';

interface Copy {
  parent: string;
  dir: string;
}
const made: Copy[] = [];
const roots: string[] = [];

async function projectWithModules(): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), 'scratch-root-'));
  roots.push(root);
  await mkdir(path.join(root, 'node_modules', 'pkg'), { recursive: true });
  await mkdir(path.join(root, 'node_modules', '.astro'), { recursive: true });
  await writeFile(path.join(root, 'node_modules', 'pkg', 'index.js'), 'ok');
  await writeFile(path.join(root, 'package.json'), '{}');
  return root;
}

async function copyOf(root: string): Promise<Copy> {
  const copy = await makeCopy(root, 'scratch-test-');
  made.push(copy);
  return copy;
}

afterEach(async () => {
  for (const copy of made.splice(0)) await removeCopy(copy.parent);
  for (const root of roots.splice(0)) await rm(root, { recursive: true });
});

describe('a scratch copy', () => {
  it('reads installed packages from the original node_modules', async () => {
    const copy = await copyOf(await projectWithModules());
    const text = await readFile(
      path.join(copy.dir, 'node_modules', 'pkg', 'index.js'),
      'utf8',
    );
    expect(text).toBe('ok');
  });

  it('keeps the Astro data store out of the original node_modules', async () => {
    const root = await projectWithModules();
    const first = await copyOf(root);
    const second = await copyOf(root);
    const store = (copy: Copy) =>
      path.join(copy.dir, 'node_modules', '.astro', 'data-store.json');
    await mkdir(path.dirname(store(first)), { recursive: true });
    await mkdir(path.dirname(store(second)), { recursive: true });
    await writeFile(store(first), 'first');
    await writeFile(store(second), 'second');
    expect(await readFile(store(first), 'utf8')).toBe('first');
    await expect(
      readFile(path.join(root, 'node_modules', '.astro', 'data-store.json')),
    ).rejects.toThrow(/ENOENT/);
  });
});
