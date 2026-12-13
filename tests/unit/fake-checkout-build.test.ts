import { spawnSync } from 'node:child_process';
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { fakeKey } from './fake-keys';

const root = path.resolve(import.meta.dirname, '../..');
const nodeBin = path.dirname(process.execPath);
const PINNED = 'acct_1UlmcvDGJ9tJxXeB';
const SKIPPED = new Set([
  'node_modules',
  'dist',
  '.git',
  '.astro',
  '.cloudflare',
  'evidence',
  'test-results',
  '.stryker-tmp',
]);

const FAKE_CHECKOUT_MARKERS = [
  'checkout/[slug]',
  'offline/checkout-control',
  'offline_checkout_path',
  'offline_world',
  'data-screen',
  'cs_test_',
];

const copies: string[] = [];
afterAll(() => {
  for (const dir of copies) rmSync(dir, { recursive: true, force: true });
});

/** Builds a private copy of the repo, so no other build shares its output folder. */
function buildInCopy(variables: Record<string, string>) {
  const dir = mkdtempSync(path.join(tmpdir(), 'fake-checkout-build-'));
  copies.push(dir);
  cpSync(root, dir, {
    recursive: true,
    filter: (source) => !SKIPPED.has(path.basename(source)),
  });
  symlinkSync(path.join(root, 'node_modules'), path.join(dir, 'node_modules'));
  const outDir = path.join(dir, 'out');
  const result = spawnSync('npm', ['run', 'build', '--', '--outDir', outDir], {
    cwd: dir,
    encoding: 'utf8',
    env: { PATH: `${nodeBin}:/usr/bin:/bin`, HOME: homedir(), ...variables },
  });
  const built = [outDir, path.join(dir, '.cloudflare', 'output')].flatMap(
    (folder) => filesIn(folder),
  );
  return {
    outcome: result.status === 0 ? 'built' : `${result.stdout}${result.stderr}`,
    built,
    markersFound: FAKE_CHECKOUT_MARKERS.filter((marker) =>
      built.some((file) => readFileSync(file, 'utf8').includes(marker)),
    ),
  };
}

function filesIn(folder: string): string[] {
  try {
    return readdirSync(folder, { recursive: true })
      .map((name) => path.join(folder, name.toString()))
      .filter((file) => statSync(file).isFile());
  } catch {
    return [];
  }
}

describe('the fake checkout in the built output', () => {
  test('an OFFLINE=true build contains every part of it', () => {
    const { outcome, built, markersFound } = buildInCopy({
      APP_ENV: 'development',
      OFFLINE: 'true',
    });
    expect(outcome).toBe('built');
    expect(built.length).toBeGreaterThan(0);
    expect(markersFound).toEqual(FAKE_CHECKOUT_MARKERS);
  }, 240_000);

  test('an OFFLINE=false build contains none of it', () => {
    const { outcome, built, markersFound } = buildInCopy({
      APP_ENV: 'development',
      OFFLINE: 'false',
      STRIPE_SECRET_KEY: fakeKey('sk_test_', 'FAKEFAKEFAKE1234'),
      STRIPE_PUBLISHABLE_KEY: fakeKey('pk_test_', 'FAKEFAKEFAKE5678'),
      STRIPE_ACCOUNT_ID: PINNED,
    });
    expect(outcome).toBe('built');
    expect(built.length).toBeGreaterThan(0);
    expect(markersFound).toEqual([]);
  }, 240_000);
});
