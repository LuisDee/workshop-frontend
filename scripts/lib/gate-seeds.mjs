import { spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pw } from './fault-seeds.mjs';

/**
 * @param {string} dir
 * @param {string[]} args
 */
export function git(dir, args) {
  const result = spawnSync(
    'git',
    ['-c', 'user.name=seeded', '-c', 'user.email=seeded@example.com', ...args],
    { cwd: dir, encoding: 'utf8' },
  );
  if (result.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
  }
}

/**
 * @param {string} dir
 * @param {string} file
 * @param {string} content
 */
export async function put(dir, file, content) {
  await mkdir(path.dirname(path.join(dir, file)), { recursive: true });
  await writeFile(path.join(dir, file), content);
}

/**
 * @param {string} dir
 * @param {string} file
 * @param {string} from
 * @param {string} to
 */
export async function replaceIn(dir, file, from, to) {
  const original = await readFile(path.join(dir, file), 'utf8');
  if (!original.includes(from)) throw new Error(`${file}: edit target missing`);
  await writeFile(path.join(dir, file), original.replace(from, to));
}

/** @param {string} dir */
export function commitAll(dir) {
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-q', '-m', 'clean change']);
}

export const BAND = `export function band(value: number): 'low' | 'mid' | 'high' {
  if (value < 10) return 'low';
  if (value < 20) return 'mid';
  return 'high';
}
`;

export const STRONG_BAND_TEST = `import { expect, test } from 'vitest';
import { band } from '../../src/lib/band';

test('band names the range a value falls in', () => {
  expect(band(9)).toBe('low');
  expect(band(10)).toBe('mid');
  expect(band(19)).toBe('mid');
  expect(band(20)).toBe('high');
});
`;

export const WEAK_BAND_TEST = `import { expect, test } from 'vitest';
import { band } from '../../src/lib/band';

test('band names the range a value falls in', () => {
  expect(band(5)).toBe('low');
});
`;

/** @param {boolean} fails */
export const flakySpec = (fails) =>
  pw(
    `test('seeded', async ({ page }, testInfo) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();${
    fails ? '\n  expect(testInfo.repeatEachIndex % 5).not.toBe(4);' : ''
  }
});`,
  );

export const FLAKY_FILE = 'tests/e2e/seeded-flaky.spec.ts';
export const BLOAT_FILE = 'public/seeded-bloat.js';
export const BLOAT = `const end = Date.now() + 600;\nwhile (Date.now() < end) {}\n/* ${'x'.repeat(120_000)} */\n`;

export const RAW_IMAGE_FILE = 'public/seeded-raw.jpg';
export const SEEDED_VIDEO_FILE = 'public/seeded.mp4';
export const RAW_IMAGE_TRAILING_BYTES = 400_000;

/** @type {(text: string) => { packages: Record<string, Record<string, unknown>> }} */
export const parseLock = JSON.parse;
