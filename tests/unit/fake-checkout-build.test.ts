import { spawn } from 'node:child_process';
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
} from 'node:fs';
import { createServer, type Server } from 'node:http';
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
  'offline/availability',
  'offline_checkout_path',
  'offline_world',
  'data-screen',
  'cs_test_',
];

const lookupKey = (
  JSON.parse(
    readFileSync(
      path.join(root, 'src/content/workshops/beginner-heels-workshop.json'),
      'utf8',
    ),
  ) as { stripeLookupKey: string }
).stripeLookupKey;

const notFound = {
  error: { type: 'invalid_request_error', code: 'resource_missing' },
};
const emptyList = (route: string) => ({
  object: 'list',
  data: [],
  has_more: false,
  url: route,
});
const paymentLink = {
  id: 'plink_stub',
  object: 'payment_link',
  active: true,
  url: 'https://buy.stripe.com/test_stub',
  line_items: {
    object: 'list',
    has_more: false,
    url: '/v1/payment_links/plink_stub/line_items',
    data: [
      {
        id: 'li_stub',
        quantity: 1,
        price: { id: 'price_stub' },
        adjustable_quantity: { enabled: false },
      },
    ],
  },
  restrictions: { completed_sessions: { limit: 50, count: 0 } },
  after_completion: {
    type: 'redirect',
    redirect: { url: 'https://x.invalid/' },
  },
  inactive_message: null,
  allow_promotion_codes: true,
  automatic_tax: { enabled: false },
  metadata: { workshop: lookupKey },
};

/** Answers the reads the build makes, so a fake key never reaches api.stripe.com. */
function answer(route: string): { status: number; body: unknown } {
  if (route === '/v1/account') return { status: 200, body: { id: PINNED } };
  if (route.startsWith('/v1/products/') || route.startsWith('/v1/coupons/')) {
    return { status: 404, body: notFound };
  }
  if (route === '/v1/prices' || route === '/v1/promotion_codes') {
    return { status: 200, body: emptyList(route) };
  }
  if (route === '/v1/payment_links') {
    return {
      status: 200,
      body: { ...emptyList(route), data: [paymentLink] },
    };
  }
  return { status: 500, body: { error: { message: `stub: no ${route}` } } };
}

function startStripeStub(): Promise<{ server: Server; host: string }> {
  const server = createServer((request, response) => {
    const { status, body } = answer(
      new URL(request.url ?? '/', 'http://stub').pathname,
    );
    response.writeHead(status, { 'content-type': 'application/json' });
    response.end(JSON.stringify(body));
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port =
        typeof address === 'object' && address !== null ? address.port : 0;
      resolve({ server, host: `127.0.0.1:${String(port)}` });
    });
  });
}

const copies: string[] = [];
afterAll(() => {
  for (const dir of copies) rmSync(dir, { recursive: true, force: true });
});

async function buildInCopy(variables: Record<string, string>) {
  const dir = mkdtempSync(path.join(tmpdir(), 'fake-checkout-build-'));
  copies.push(dir);
  cpSync(root, dir, {
    recursive: true,
    filter: (source) => !SKIPPED.has(path.basename(source)),
  });
  symlinkSync(path.join(root, 'node_modules'), path.join(dir, 'node_modules'));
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
