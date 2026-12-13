import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { checkImages } from '../../scripts/images.mjs';
import { IMAGE_BUDGETS } from '../../scripts/images/budgets.mjs';

const dir = mkdtempSync(path.join(tmpdir(), 'images-budget-'));
const astro = path.join(dir, '_astro');
mkdirSync(astro);
const big = IMAGE_BUDGETS.webp.budgetBytes + 1;
writeFileSync(path.join(astro, 'fat.webp'), Buffer.alloc(big));
writeFileSync(path.join(astro, 'slim.webp'), Buffer.alloc(100));
writeFileSync(path.join(astro, 'index.js'), Buffer.alloc(big));

test('an image over its budget is named with its size and budget', () => {
  const { images, problems } = checkImages(dir, IMAGE_BUDGETS);
  expect(images).toBe(2);
  expect(problems).toEqual([
    `${path.join(astro, 'fat.webp')} is ${String(big)} B, over its budget of ${String(IMAGE_BUDGETS.webp.budgetBytes)} B`,
  ]);
});

test('the command exits 1 and names the fat image', () => {
  const result = spawnSync(
    'node',
    ['scripts/images.mjs', '--check', '--dir', dir],
    { encoding: 'utf8' },
  );
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('fat.webp');
  expect(result.stdout).toContain('images:check 2 images, 1 problems');
});

test('the command exits 0 when every image fits', () => {
  const fine = mkdtempSync(path.join(tmpdir(), 'images-budget-ok-'));
  mkdirSync(path.join(fine, '_astro'));
  writeFileSync(path.join(fine, '_astro', 'slim.png'), Buffer.alloc(100));
  const result = spawnSync(
    'node',
    ['scripts/images.mjs', '--check', '--dir', fine],
    { encoding: 'utf8' },
  );
  expect(result.status).toBe(0);
  expect(result.stdout).toContain('images:check 1 images, 0 problems');
});

test('a folder with no _astro directory fails instead of passing empty', () => {
  const empty = mkdtempSync(path.join(tmpdir(), 'images-empty-'));
  const result = spawnSync(
    'node',
    ['scripts/images.mjs', '--check', '--dir', empty],
    { encoding: 'utf8' },
  );
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('nothing was checked');
});
