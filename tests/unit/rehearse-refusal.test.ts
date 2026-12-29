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

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'rehearse-refusal-'));
  writeFileSync(path.join(dir, 'trap.mjs'), TRAP);
});
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

function run(name: string, env: Record<string, string>) {
  const log = path.join(dir, `${name}.log`);
  const result = spawnSync(
    process.execPath,
    ['--import', pathToFileURL(path.join(dir, 'trap.mjs')).href, script],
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
