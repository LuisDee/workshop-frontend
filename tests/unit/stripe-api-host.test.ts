import { describe, expect, it } from 'vitest';
import { checkEnvironment, type EnvironmentConfig } from '../../src/env/guard';
import { parseEnvironment } from '../../src/env/parse';
import { fakeKey } from './fake-keys';

const PINNED = 'acct_1Uot77PUNjop5cR2';
const BODY = 'FAKEFAKE1234wxyz';
const TEST_KEY = fakeKey('sk_test_', BODY);
const LIVE_KEY = fakeKey('sk_live_', BODY);

const base: EnvironmentConfig = {
  environment: 'development',
  offline: false,
  stripeSecretKey: TEST_KEY,
  stripeAccountId: PINNED,
};

const withHost = (
  stripeApiHost: string,
  more: Partial<EnvironmentConfig> = {},
) => checkEnvironment({ ...base, stripeApiHost, ...more });

describe('STRIPE_API_HOST is read from the environment', () => {
  it('parses to the host, and unset or empty means none', () => {
    expect(
      parseEnvironment({ STRIPE_API_HOST: '127.0.0.1:4010' }).stripeApiHost,
    ).toBe('127.0.0.1:4010');
    expect(
      parseEnvironment({ STRIPE_API_HOST: '' }).stripeApiHost,
    ).toBeUndefined();
    expect(parseEnvironment({}).stripeApiHost).toBeUndefined();
  });
});

describe('STRIPE_API_HOST is accepted only as a loopback stub with a test key', () => {
  it.each(['127.0.0.1:4010', 'localhost:4010', '127.0.0.1', 'localhost'])(
    'accepts %s with a test key',
    (host) => {
      expect(withHost(host)).toEqual({ ok: true });
    },
  );

  it('accepts a restricted test key', () => {
    expect(
      withHost('127.0.0.1:4010', {
        stripeSecretKey: fakeKey('rk_test_', BODY),
      }),
    ).toEqual({ ok: true });
  });

  it('refuses a host that is not loopback', () => {
    expect(withHost('api.stripe.com')).toMatchObject({
      ok: false,
      rule: 'api-host',
    });
    expect(withHost('10.0.0.5:80')).toMatchObject({
      ok: false,
      rule: 'api-host',
    });
  });

  it.each([
    '127.0.0.1.evil.com',
    '127.0.0.1.evil.com:80',
    'localhost.evil.com:4010',
    'evil.com:4010@localhost',
    'localhost@evil.com',
    'user@127.0.0.1:4010',
    'localhost:4010/v1',
    'localhost:4010?x=1',
    'http://localhost:4010',
    'localhost:99999',
    'localhost:0',
    'localhost:',
    ' localhost:4010',
  ])('refuses the lookalike %j', (host) => {
    expect(withHost(host)).toMatchObject({ ok: false, rule: 'api-host' });
  });

  it('refuses a live key with a loopback host, and never prints it', () => {
    const result = withHost('127.0.0.1:4010', { stripeSecretKey: LIVE_KEY });
    expect(result).toMatchObject({ ok: false, rule: 'api-host' });
    expect(JSON.stringify(result)).not.toContain(LIVE_KEY);
  });

  it('refuses a host with no key at all', () => {
    expect(
      withHost('127.0.0.1:4010', { stripeSecretKey: undefined }),
    ).toMatchObject({ ok: false, rule: 'api-host' });
  });

  it('refuses a host when APP_ENV is production', () => {
    const result = withHost('127.0.0.1:4010', {
      environment: 'production',
      stripeSecretKey: LIVE_KEY,
    });
    expect(result).toMatchObject({ ok: false, rule: 'api-host' });
    expect(JSON.stringify(result)).not.toContain(LIVE_KEY);
  });

  it('leaves the existing mode checks in force with a host set', () => {
    expect(
      withHost('127.0.0.1:4010', {
        stripePublishableKey: fakeKey('pk_live_', BODY),
      }),
    ).toMatchObject({ ok: false, rule: 'public-key-mode' });
  });
});
