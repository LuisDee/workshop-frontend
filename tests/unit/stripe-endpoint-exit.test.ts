import { spawn } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from 'vitest';
import { fakeKey } from './fake-keys';

const root = path.resolve(import.meta.dirname, '../..');
const nodeBin = path.dirname(process.execPath);
const PINNED = 'acct_1Uot77PUNjop5cR2';
const KEY = fakeKey('rk_test_', 'FAKEFAKEFAKE1234');

const notFound = {
  error: {
    type: 'invalid_request_error',
    code: 'resource_missing',
    message: 'No such object',
  },
};
const noPermission = {
  error: {
    type: 'invalid_request_error',
    code: 'more_permissions_required',
    message:
      "The provided key does not have the required permissions for this endpoint. Having the 'webhook_endpoint_read' permission would allow this request to continue.",
  },
};

const scratch = mkdtempSync(path.join(tmpdir(), 'endpoint-exit-'));
const passBin = path.join(scratch, 'bin');
const storeDir = path.join(scratch, 'store');
const emptyBin = path.join(scratch, 'empty');

let server: http.Server;
let port = 0;
let requests: string[] = [];

beforeAll(async () => {
  for (const dir of [passBin, storeDir, emptyBin]) mkdirSync(dir);
  writeFileSync(path.join(storeDir, '.gpg-id'), 'key');
  writeFileSync(path.join(passBin, 'pass'), '#!/bin/sh\nexit 1\n');
  chmodSync(path.join(passBin, 'pass'), 0o755);
  server = http.createServer((request, response) => {
    const url = request.url ?? '';
    requests.push(`${request.method ?? ''} ${url}`);
    const send = (status: number, body: unknown) => {
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(JSON.stringify(body));
    };
    if (url.startsWith('/v1/account')) {
      send(200, { id: PINNED, object: 'account' });
    } else if (url.startsWith('/v1/webhook_endpoints')) {
      send(403, noPermission);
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
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
});
afterAll(() => {
  server.close();
});
beforeEach(() => {
  requests = [];
});

function run(script: string, args: string[], bin: string) {
  return new Promise<{ status: number | null; output: string }>((resolve) => {
    const child = spawn(
      process.execPath,
      [
        '--import',
        `${pathToFileURL(path.join(import.meta.dirname, 'stripe-http-redirect.ts')).href}?port=${String(port)}`,
        script,
        ...args,
      ],
      {
        cwd: root,
        env: {
          PATH: `${bin}:${nodeBin}:/usr/bin:/bin`,
          HOME: homedir(),
          PASSWORD_STORE_DIR: storeDir,
          STRIPE_SECRET_KEY: KEY,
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

const endpointCalls = () =>
  requests.filter((request) => request.includes('webhook_endpoints'));

describe('a key that cannot touch webhook endpoints, on a machine with no password store', () => {
  test.each([
    ['stripe:sync', []],
    ['stripe:verify', ['--check']],
  ])(
    '%s makes no endpoint call and does not fail because of one',
    async (_name, args) => {
      const result = await run('scripts/stripe-sync.mjs', args, emptyBin);
      expect(endpointCalls()).toEqual([]);
      expect(result.output).not.toMatch(/endpoint/i);
      expect(result.status).toBe(args.length === 0 ? 0 : 2);
    },
  );

  test('stripe:endpoint refuses before any endpoint call and exits 1', async () => {
    const result = await run(
      'scripts/stripe-endpoint.mjs',
      ['--apply'],
      emptyBin,
    );
    expect(endpointCalls()).toEqual([]);
    expect(result.output).toContain('stripe:endpoint failed');
    expect(result.output).toContain('no password store');
    expect(result.status).toBe(1);
  });
});

describe('stripe:endpoint with a password store and a key that cannot read endpoints', () => {
  test.each([[[]], [['--apply']], [['--check']]])(
    'says which permission is missing and exits 1 (%j)',
    async (args) => {
      const result = await run('scripts/stripe-endpoint.mjs', args, passBin);
      expect(result.output).toContain('webhook_endpoint_read');
      expect(result.output).not.toContain(KEY);
      expect(result.status).toBe(1);
      expect(
        endpointCalls().filter((request) => !request.startsWith('GET')),
      ).toEqual([]);
    },
  );
});
