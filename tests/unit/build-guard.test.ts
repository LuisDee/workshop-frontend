import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { fakeKey } from './fake-keys';

const root = path.resolve(import.meta.dirname, '../..');
const nodeBin = path.dirname(process.execPath);
const PINNED = 'acct_1Uot77PUNjop5cR2';

let outDir = '';
beforeAll(() => {
  outDir = mkdtempSync(path.join(tmpdir(), 'build-guard-'));
});
afterAll(() => {
  rmSync(outDir, { recursive: true, force: true });
});

function build(variables: Record<string, string>) {
  const result = spawnSync('npm', ['run', 'build', '--', '--outDir', outDir], {
    cwd: root,
    encoding: 'utf8',
    env: {
      PATH: `${nodeBin}:/usr/bin:/bin`,
      HOME: homedir(),
      ...variables,
    },
  });
  return {
    status: result.status,
    output: `${result.stdout}${result.stderr}`,
  };
}

const FAKE_LIVE_SECRET = fakeKey('sk_live_', 'FAKEFAKEFAKE1234');
const FAKE_LIVE_PUBLIC = fakeKey('pk_live_', 'FAKEFAKEFAKE5678');
const FAKE_TEST_SECRET = fakeKey('sk_test_', 'FAKEFAKEFAKE1234');
const FAKE_TEST_PUBLIC = fakeKey('pk_test_', 'FAKEFAKEFAKE5678');

const badBuilds = [
  {
    name: 'production with a test secret key',
    rule: 'secret-key-mode',
    fullKey: FAKE_TEST_SECRET,
    variables: {
      APP_ENV: 'production',
      OFFLINE: 'false',
      STRIPE_SECRET_KEY: FAKE_TEST_SECRET,
      STRIPE_PUBLISHABLE_KEY: FAKE_LIVE_PUBLIC,
      STRIPE_ACCOUNT_ID: PINNED,
    },
  },
  {
    name: 'development with a live secret key',
    rule: 'secret-key-mode',
    fullKey: FAKE_LIVE_SECRET,
    variables: {
      APP_ENV: 'development',
      OFFLINE: 'false',
      STRIPE_SECRET_KEY: FAKE_LIVE_SECRET,
      STRIPE_PUBLISHABLE_KEY: FAKE_TEST_PUBLIC,
      STRIPE_ACCOUNT_ID: PINNED,
    },
  },
  {
    name: 'development with a live publishable key',
    rule: 'public-key-mode',
    fullKey: FAKE_LIVE_PUBLIC,
    variables: {
      APP_ENV: 'development',
      STRIPE_PUBLISHABLE_KEY: FAKE_LIVE_PUBLIC,
    },
  },
  {
    name: 'development with the wrong account id',
    rule: 'account-pinned',
    fullKey: FAKE_TEST_SECRET,
    variables: {
      APP_ENV: 'development',
      OFFLINE: 'false',
      STRIPE_SECRET_KEY: FAKE_TEST_SECRET,
      STRIPE_PUBLISHABLE_KEY: FAKE_TEST_PUBLIC,
      STRIPE_ACCOUNT_ID: 'acct_1WRONGWRONGWRONG',
    },
  },
  {
    name: 'production with live keys and the sandbox account',
    rule: 'account-pinned',
    fullKey: FAKE_LIVE_SECRET,
    variables: {
      APP_ENV: 'production',
      OFFLINE: 'false',
      STRIPE_SECRET_KEY: FAKE_LIVE_SECRET,
      STRIPE_PUBLISHABLE_KEY: FAKE_LIVE_PUBLIC,
      STRIPE_ACCOUNT_ID: 'acct_1Uot77PUNjop5cR2',
    },
  },
  {
    name: 'online with no keys at all',
    rule: 'required-when-online',
    fullKey: undefined,
    variables: { APP_ENV: 'development', OFFLINE: 'false' },
  },
] as const;

const withKey = badBuilds.flatMap(({ fullKey, ...rest }) =>
  fullKey === undefined ? [] : [{ ...rest, fullKey }],
);
const withoutKey = badBuilds.filter((b) => b.fullKey === undefined);

describe('npm run build', () => {
  test.each(withKey)(
    'stops, names the rule and never prints the key: $name',
    ({ rule, fullKey, variables }) => {
      const { status, output } = build(variables);
      expect(status).not.toBe(0);
      expect(output).toContain(`rule "${rule}" broken`);
      expect(output).not.toContain(fullKey);
    },
    120_000,
  );

  test.each(withoutKey)(
    'stops and names the rule: $name',
    ({ rule, variables }) => {
      const { status, output } = build(variables);
      expect(status).not.toBe(0);
      expect(output).toContain(`rule "${rule}" broken`);
    },
    120_000,
  );

  test('the offline default build with no keys passes', () => {
    const { status, output } = build({});
    expect(output).not.toContain('environment guard');
    expect(status).toBe(0);
  }, 120_000);
});
