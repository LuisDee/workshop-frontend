import { spawn } from 'node:child_process';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { homedir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { fakeKey } from './fake-keys';

const root = path.resolve(import.meta.dirname, '../..');
const nodeBin = path.dirname(process.execPath);
const PINNED = 'acct_1Uot77PUNjop5cR2';
const KEY = fakeKey('sk_test_', 'FAKEFAKEFAKE1234');

const notFound = {
  error: {
    type: 'invalid_request_error',
    code: 'resource_missing',
    message: 'No such object',
  },
};

let stripe: http.Server;
let port = 0;

beforeAll(async () => {
  stripe = http.createServer((request, response) => {
    const url = request.url ?? '';
    const send = (status: number, body: unknown) => {
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(JSON.stringify(body));
    };
    if (url.startsWith('/v1/account')) {
      send(200, { id: PINNED, object: 'account' });
    } else if (url.startsWith('/v1/payment_method_configurations')) {
      send(200, {
        object: 'list',
        has_more: false,
        url,
        data: [
          {
            id: 'pmc_default',
            object: 'payment_method_configuration',
            is_default: true,
            application: null,
            card: { display_preference: { preference: 'on', value: 'on' } },
            link: { display_preference: { preference: 'off', value: 'off' } },
          },
        ],
      });
    } else if (/^\/v1\/(products|coupons)\//.test(url)) {
      send(404, notFound);
    } else {
      send(200, { object: 'list', data: [], has_more: false, url });
    }
  });
  await new Promise<void>((resolve) => stripe.listen(0, '127.0.0.1', resolve));
  port = (stripe.address() as AddressInfo).port;
});
afterAll(() => {
  stripe.close();
});

function run(args: string[], key: string) {
  return new Promise<{ status: number | null; output: string }>((resolve) => {
    const child = spawn(
      process.execPath,
      [
        '--import',
        `${pathToFileURL(path.join(import.meta.dirname, 'stripe-http-redirect.ts')).href}?port=${String(port)}`,
        'scripts/stripe-sync.mjs',
        ...args,
      ],
      {
        cwd: root,
        env: {
          PATH: `${nodeBin}:/usr/bin:/bin`,
          HOME: homedir(),
          STRIPE_SECRET_KEY: key,
        },
      },
    );
    let output = '';
    child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()));
    child.stderr.on('data', (chunk: Buffer) => (output += chunk.toString()));
    child.on('close', (status) => {
      resolve({ status, output });
    });
  });
}

describe('the exit code of npm run stripe:verify', () => {
  test('is 2 and names the drift when Stripe holds nothing the workshop file describes', async () => {
    const result = await run(['--check'], KEY);
    expect(result.output).toContain('drift:');
    expect(result.status).toBe(2);
  });

  test('is 1 when the run fails, here with no key', async () => {
    const result = await run(['--check'], '');
    expect(result.output).toContain('stripe:verify failed');
    expect(result.status).toBe(1);
  });
});
