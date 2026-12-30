import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fakeKey } from './fake-keys';

const root = path.resolve(import.meta.dirname, '../..');
const script = path.join(root, 'scripts/rehearse-corrected-email.mjs');
const BODY = 'rehearsalRefusalBody1234';

// Records every connection and request the script tries, and lets none out.
const TRAP = `
import { appendFileSync } from 'node:fs';
import net from 'node:net';
const record = (what) => {
  appendFileSync(process.env.NETWORK_LOG, what + '\\n');
  throw new Error('the network is off in this test');
};
net.Socket.prototype.connect = function (...args) {
  record('connect ' + JSON.stringify(args[0]));
};
globalThis.fetch = async (input) => record('fetch ' + String(input));
`;

// The same trap, but Stripe's account answer is another account. Nothing else
// is answered.
const OTHER_ACCOUNT = `
import './trap.mjs';
import https from 'node:https';
import { Readable, Writable } from 'node:stream';
import { syncBuiltinESMExports } from 'node:module';
https.request = (options) => {
  if (options.path !== '/v1/account') throw new Error('unexpected request');
  const request = new Writable({ write: (chunk, encoding, done) => done() });
  request.setTimeout = () => request;
  request.on('finish', () => {
    const answer = Readable.from([
      Buffer.from('{"id":"acct_unrelated","object":"account"}'),
    ]);
    answer.statusCode = 200;
    answer.headers = { 'content-type': 'application/json' };
    request.emit('response', answer);
  });
  return request;
};
syncBuiltinESMExports();
`;

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'rehearse-refusal-'));
  writeFileSync(path.join(dir, 'trap.mjs'), TRAP);
  writeFileSync(path.join(dir, 'other-account.mjs'), OTHER_ACCOUNT);
});
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

function run(name: string, env: Record<string, string>, preload = 'trap.mjs') {
  const log = path.join(dir, `${name}.log`);
  const result = spawnSync(
    process.execPath,
    ['--import', pathToFileURL(path.join(dir, preload)).href, script],
    {
      cwd: root,
      encoding: 'utf8',
      env: { PATH: '/usr/bin:/bin', NETWORK_LOG: log, ...env },
      timeout: 60_000,
    },
  );
  return {
    status: result.status,
    printed: `${result.stdout}${result.stderr}`,
    network: existsSync(log) ? readFileSync(log, 'utf8') : '',
  };
}

describe('the corrected-email rehearsal refuses before any request', () => {
  it.each([
    ['a live key', { STRIPE_SECRET_KEY: fakeKey('sk_live_', BODY) }],
    ['a restricted live key', { STRIPE_SECRET_KEY: fakeKey('rk_live_', BODY) }],
    ['no key', {}],
    [
      'a test key with APP_ENV=production',
      { STRIPE_SECRET_KEY: fakeKey('sk_test_', BODY), APP_ENV: 'production' },
    ],
  ])('%s', (name, env) => {
    const result = run(name, env);
    expect(result.status).toBe(1);
    expect(result.printed).toContain('FAIL step 1');
    expect(result.printed).not.toContain(BODY);
    expect(result.network).toBe('');
  });

  it('refuses a test key of any other account', () => {
    const result = run(
      'another account',
      { STRIPE_SECRET_KEY: fakeKey('sk_test_', BODY) },
      'other-account.mjs',
    );
    expect(result.status).toBe(1);
    expect(result.printed).toContain('FAIL step 1');
    expect(result.printed).toContain('not the pinned sandbox account');
    expect(result.printed).not.toContain(BODY);
  });

  it('asks Stripe whose key a test key is, and prints no key when that fails', () => {
    const result = run('a test key', {
      STRIPE_SECRET_KEY: fakeKey('sk_test_', BODY),
    });
    expect(result.status).toBe(1);
    expect(result.network).toContain('api.stripe.com');
    expect(result.printed).toContain('FAIL step 1');
    expect(result.printed).not.toContain(BODY);
  });
});
