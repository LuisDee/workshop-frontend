import { spawn } from 'node:child_process';
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { fakeKey } from './fake-keys';
import { PINNED, startStripeStub } from './support/stripe-stub';
import { editJson, linkNodeModules } from './support/build-copy';

const root = path.resolve(import.meta.dirname, '../..');
const nodeBin = path.dirname(process.execPath);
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
  'offline/availability',
  'offline_checkout_path',
  'offline_world',
  'data-screen',
  'cs_test_',
];

const copies: string[] = [];
afterAll(() => {
  for (const dir of copies) rmSync(dir, { recursive: true, force: true });
});

async function buildInCopy(
  variables: Record<string, string>,
  earlyPlaces?: number,
) {
  const dir = mkdtempSync(path.join(tmpdir(), 'fake-checkout-build-'));
  copies.push(dir);
  cpSync(root, dir, {
    recursive: true,
    filter: (source) => !SKIPPED.has(path.basename(source)),
  });
  linkNodeModules(dir);
  if (earlyPlaces !== undefined)
    editJson(
      path.join(dir, 'src/content/workshops/beginner-heels-workshop.json'),
      (file) => {
        file.earlyBird = { ...(file.earlyBird as object), places: earlyPlaces };
      },
    );
  const outDir = path.join(dir, 'out');
  const result = await new Promise<{ status: number | null; output: string }>(
    (resolve) => {
      const child = spawn('npm', ['run', 'build', '--', '--outDir', outDir], {
        cwd: dir,
        env: {
          PATH: `${nodeBin}:/usr/bin:/bin`,
          HOME: homedir(),
          ...variables,
        },
      });
      let output = '';
      child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()));
      child.stderr.on('data', (chunk: Buffer) => (output += chunk.toString()));
      child.on('close', (status) => {
        resolve({ status, output });
      });
    },
  );
  const built = [outDir, path.join(dir, '.cloudflare', 'output')].flatMap(
    (folder) => filesIn(folder),
  );
  return {
    outcome: result.status === 0 ? 'built' : result.output,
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
  test('an OFFLINE=true build contains every part of it', async () => {
    const { outcome, built, markersFound } = await buildInCopy({
      APP_ENV: 'development',
      OFFLINE: 'true',
    });
    expect(outcome).toBe('built');
    expect(built.length).toBeGreaterThan(0);
    expect(markersFound).toEqual(FAKE_CHECKOUT_MARKERS);
  }, 240_000);

  test('an OFFLINE=false build contains none of it', async () => {
    const stub = await startStripeStub();
    const { outcome, built, markersFound } = await buildInCopy({
      APP_ENV: 'development',
      OFFLINE: 'false',
      STRIPE_SECRET_KEY: fakeKey('sk_test_', 'FAKEFAKEFAKE1234'),
      STRIPE_PUBLISHABLE_KEY: fakeKey('pk_test_', 'FAKEFAKEFAKE5678'),
      STRIPE_ACCOUNT_ID: PINNED,
      STRIPE_API_HOST: stub.host,
    }).finally(() => {
      stub.server.close();
    });
    expect(outcome).toBe('built');
    expect(built.length).toBeGreaterThan(0);
    expect(markersFound).toEqual([]);
  }, 240_000);
});

test('a capped build with early full bakes standard into both controls and the Event', async () => {
  const stub = await startStripeStub(2);
  const { outcome, built } = await buildInCopy(
    {
      APP_ENV: 'development',
      OFFLINE: 'false',
      SOURCE_DATE_EPOCH: String(Date.parse('2026-12-20') / 1000),
      STRIPE_SECRET_KEY: fakeKey('sk_test_', 'FAKEFAKEFAKE1234'),
      STRIPE_PUBLISHABLE_KEY: fakeKey('pk_test_', 'FAKEFAKEFAKE5678'),
      STRIPE_ACCOUNT_ID: PINNED,
      STRIPE_API_HOST: stub.host,
    },
    2,
  ).finally(() => stub.server.close());
  expect(outcome).toBe('built');
  const html = readFileSync(
    built.find((name) => name.endsWith('/assets/index.html')) ?? '',
    'utf8',
  );
  for (const id of ['buy-link', 'buy-link-ticket']) {
    expect(html).toMatch(
      new RegExp(
        `<a[^>]*data-testid="${id}"[^>]*href="https://buy.stripe.com/test_stub"`,
      ),
    );
  }
  expect(html).toContain('Early bird has sold out.');
  expect(html).not.toContain('standard-fallback');
  expect(html).toContain('data-tier="standard"');
  expect(html).toContain('"price":"65.00"');
  expect(html).not.toContain('validThrough');
}, 240_000);
