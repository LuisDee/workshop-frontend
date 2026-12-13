import { mkdtempSync, mkdirSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { linkNodeModules } from './support/build-copy';

const root = path.resolve(import.meta.dirname, '../..');
const copies: string[] = [];

function copyWithModules() {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'cache-copy-')));
  copies.push(dir);
  linkNodeModules(dir);
  return dir;
}

afterEach(() => {
  copies.splice(0).forEach((dir) => {
    rmSync(dir, { recursive: true, force: true });
  });
});

test('a site copy keeps its Astro cache to itself, so parallel builds cannot read each other', () => {
  const dir = copyWithModules();
  const cache = path.join(dir, 'node_modules', '.astro');
  mkdirSync(cache, { recursive: true });
  expect(realpathSync(cache).startsWith(`${dir}${path.sep}`)).toBe(true);
});

test('a site copy still resolves packages from the repository install', () => {
  const dir = copyWithModules();
  expect(realpathSync(path.join(dir, 'node_modules', 'astro'))).toBe(
    realpathSync(path.join(root, 'node_modules', 'astro')),
  );
});
