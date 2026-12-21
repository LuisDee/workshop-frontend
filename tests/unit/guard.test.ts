import { test, fc } from '@fast-check/vitest';
import { describe, expect, it } from 'vitest';
import {
  checkEnvironment,
  redactKey,
  scrubKeys,
  type AppEnvironment,
  type EnvironmentConfig,
  type GuardResult,
  type RuleId,
} from '../../src/env/guard';
import { FakeStripe } from '../../src/stripe/fake';
import { fakeKey } from './fake-keys';

const PINNED = 'acct_1Uot77PUNjop5cR2';
const LIVE_ID = 'acct_1UotGCBgKkXm2pI9';
const OTHER = 'acct_1AAAAAAAAAAAAAAA';
const BODY = 'FAKEFAKE1234wxyz';

const environments: AppEnvironment[] = [
  'production',
  'preview',
  'development',
  'test',
];
const secretPrefixes = [
  'sk_live_',
  'sk_test_',
  'rk_live_',
  'rk_test_',
  'missing',
  'sk_junk_',
  'SK_TEST_',
  'pk_test_',
  'sk_test_+ws',
  'sk_live_+ws',
] as const;
const publicPrefixes = [
  'pk_live_',
  'pk_test_',
  'missing',
  'pk_junk_',
  'PK_LIVE_',
  'sk_test_',
  'pk_test_+ws',
  'pk_live_+ws',
] as const;
const accounts = ['pinned', 'other', 'missing'] as const;

const WS = '+ws';
const keyFor = (prefix: string) => {
  if (prefix === 'missing') return undefined;
  if (prefix.endsWith(WS)) return `${prefix.slice(0, -WS.length)}${BODY}\n`;
  return `${prefix}${BODY}`;
};
const accountFor = (
  kind: (typeof accounts)[number],
  environment: AppEnvironment,
) =>
  ({
    pinned: environment === 'production' ? LIVE_ID : PINNED,
    other: OTHER,
    missing: undefined,
  })[kind];

/** The verdict in plain terms, written without the guard's tables. */
function oracle(
  environment: AppEnvironment,
  secretPrefix: string,
  publicPrefix: string,
  account: (typeof accounts)[number],
  offline: boolean,
): RuleId | undefined {
  const live = environment === 'production';
  const goodSecret = live ? ['sk_live_', 'rk_live_'] : ['sk_test_', 'rk_test_'];
  const goodPublic = live ? ['pk_live_'] : ['pk_test_'];
  if (secretPrefix.endsWith(WS)) return 'secret-key-mode';
  if (secretPrefix !== 'missing' && !goodSecret.includes(secretPrefix)) {
    return 'secret-key-mode';
  }
  if (publicPrefix.endsWith(WS)) return 'public-key-mode';
  if (publicPrefix !== 'missing' && !goodPublic.includes(publicPrefix)) {
    return 'public-key-mode';
  }
  if (account === 'other') return 'account-pinned';
  const somethingMissing = secretPrefix === 'missing' || account === 'missing';
  if (!offline && somethingMissing) return 'required-when-online';
  return undefined;
}

const table = environments.flatMap((environment) =>
  secretPrefixes.flatMap((secret) =>
    publicPrefixes.flatMap((pub) =>
      accounts.flatMap((account) =>
        [true, false].map((offline) => ({
          environment,
          secret,
          pub,
          account,
          offline,
        })),
      ),
    ),
  ),
);

const configOf = (row: (typeof table)[number]): EnvironmentConfig => ({
  environment: row.environment,
  offline: row.offline,
  stripeSecretKey: keyFor(row.secret),
  stripePublishableKey: keyFor(row.pub),
  stripeAccountId: accountFor(row.account, row.environment),
});

const verdictOf = (row: (typeof table)[number]) =>
  oracle(row.environment, row.secret, row.pub, row.account, row.offline);

const accepted = table.filter((row) => verdictOf(row) === undefined);
const refused = table.flatMap((row) => {
  const rule = verdictOf(row);
  return rule === undefined ? [] : [{ ...row, rule }];
});

describe('checkEnvironment, every combination', () => {
  it.each(accepted)(
    'accepts $environment secret=$secret public=$pub account=$account offline=$offline',
    (row) => {
      expect(checkEnvironment(configOf(row))).toEqual({ ok: true });
    },
  );

  it.each(refused)(
    'refuses on $rule: $environment secret=$secret public=$pub account=$account offline=$offline',
    (row) => {
      expect(checkEnvironment(configOf(row))).toMatchObject({
        ok: false,
        rule: row.rule,
      });
    },
  );

  it('both verdicts are present and together cover the whole table', () => {
    expect(accepted.length).toBeGreaterThan(0);
    expect(refused.length).toBeGreaterThan(0);
    expect(accepted.length + refused.length).toBe(table.length);
  });

  it('the table is large enough to mean something', () => {
    expect(table.length).toBe(4 * 10 * 8 * 3 * 2);
  });

  it('a fully correct non-production config is accepted', () => {
    expect(
      checkEnvironment({
        environment: 'preview',
        offline: false,
        stripeSecretKey: `rk_test_${BODY}`,
        stripePublishableKey: `pk_test_${BODY}`,
        stripeAccountId: PINNED,
      }),
    ).toEqual({ ok: true });
  });

  it('production accepts live keys with the organiser live account', () => {
    expect(
      checkEnvironment({
        environment: 'production',
        offline: false,
        stripeSecretKey: `sk_live_${BODY}`,
        stripePublishableKey: `pk_live_${BODY}`,
        stripeAccountId: LIVE_ID,
      }),
    ).toEqual({ ok: true });
  });

  it('production refuses the sandbox account even with live keys', () => {
    const result = checkEnvironment({
      environment: 'production',
      offline: false,
      stripeSecretKey: `sk_live_${BODY}`,
      stripePublishableKey: `pk_live_${BODY}`,
      stripeAccountId: PINNED,
    });
    expect(result).toMatchObject({ ok: false, rule: 'account-pinned' });
  });
});

describe('the pinned sandbox account', () => {
  const NEW_ID = 'acct_1Uot77PUNjop5cR2';
  const OLD_ID = 'acct_1UlmcvDGJ9tJxXeB';
  const sandboxes = ['preview', 'development', 'test'] as const;
  const config = (env: AppEnvironment, account: string): EnvironmentConfig => ({
    environment: env,
    offline: false,
    stripeSecretKey: `rk_test_${BODY}`,
    stripeAccountId: account,
  });

  it.each(sandboxes)('%s accepts the new sandbox account', (env) => {
    expect(checkEnvironment(config(env, NEW_ID))).toEqual({ ok: true });
  });

  it.each(sandboxes)('%s refuses the old sandbox account', (env) => {
    expect(checkEnvironment(config(env, OLD_ID))).toEqual({
      ok: false,
      rule: 'account-pinned',
      message: `environment guard: rule "account-pinned" broken: ${env} is pinned to ${NEW_ID}, got ${OLD_ID}`,
    });
  });

  it.each([NEW_ID, OLD_ID])(
    'production refuses the sandbox account %s',
    (account) => {
      expect(
        checkEnvironment({
          environment: 'production',
          offline: false,
          stripeSecretKey: `sk_live_${BODY}`,
          stripeAccountId: account,
        }),
      ).toEqual({
        ok: false,
        rule: 'account-pinned',
        message: `environment guard: rule "account-pinned" broken: production is pinned to ${LIVE_ID}, got ${account}`,
      });
    },
  );

  it('the fake gateway default account passes the guard in the test environment', () => {
    expect(
      checkEnvironment({
        environment: 'test',
        offline: false,
        stripeSecretKey: `sk_test_${BODY}`,
        stripeAccountId: new FakeStripe().accountId,
      }),
    ).toEqual({ ok: true });
  });
});

const body = fc.stringMatching(/^[A-Za-z0-9]{8,24}$/);
const environment = fc.constantFrom(...environments);
const nonProduction = fc.constantFrom<AppEnvironment>(
  'preview',
  'development',
  'test',
);
const modeFor = {
  production: 'live',
  preview: 'test',
  development: 'test',
  test: 'test',
} as const satisfies Record<AppEnvironment, string>;
const messageOf = (result: GuardResult) => (result.ok ? '' : result.message);

describe('properties', () => {
  test.prop([body, fc.constantFrom('sk_', 'rk_'), fc.boolean()])(
    'a test secret key is never accepted in production, by the key-mode rule',
    (a, kind, offline) => {
      const result = checkEnvironment({
        environment: 'production',
        offline,
        stripeAccountId: PINNED,
        stripeSecretKey: `${kind}test_${a}`,
      });
      expect(result).toMatchObject({ ok: false, rule: 'secret-key-mode' });
    },
  );

  test.prop([body, fc.boolean()])(
    'a test publishable key is never accepted in production, by the key-mode rule',
    (b, offline) => {
      const result = checkEnvironment({
        environment: 'production',
        offline,
        stripeAccountId: PINNED,
        stripePublishableKey: `pk_test_${b}`,
      });
      expect(result).toMatchObject({ ok: false, rule: 'public-key-mode' });
    },
  );

  test.prop([nonProduction, body, fc.constantFrom('sk_', 'rk_')])(
    'a live secret key is never accepted outside production',
    (env, a, kind) => {
      const result = checkEnvironment({
        environment: env,
        offline: true,
        stripeSecretKey: `${kind}live_${a}`,
      });
      expect(result.ok).toBe(false);
    },
  );

  test.prop([nonProduction, body])(
    'a live publishable key is never accepted outside production',
    (env, a) => {
      const result = checkEnvironment({
        environment: env,
        offline: true,
        stripePublishableKey: `pk_live_${a}`,
      });
      expect(result.ok).toBe(false);
    },
  );

  test.prop([
    environment,
    fc.stringMatching(/^acct_[A-Za-z0-9]{10,20}$/).filter((a) => a !== PINNED),
    fc.boolean(),
  ])('a wrong account id is never accepted', (env, account, offline) => {
    const m = modeFor[env];
    const result = checkEnvironment({
      environment: env,
      offline,
      stripeSecretKey: `sk_${m}_${BODY}`,
      stripePublishableKey: `pk_${m}_${BODY}`,
      stripeAccountId: account,
    });
    expect(result).toMatchObject({ ok: false, rule: 'account-pinned' });
  });

  test.prop([body])(
    'a key placed in the account field is redacted, not printed',
    (a) => {
      const result = checkEnvironment({
        environment: 'development',
        offline: true,
        stripeAccountId: `sk_test_${a}`,
      });
      expect(result).toMatchObject({ ok: false, rule: 'account-pinned' });
      expect(messageOf(result)).not.toContain(a);
    },
  );

  test.prop([
    environment,
    fc.constantFrom('sk_live_', 'sk_test_', 'rk_live_', 'rk_test_', 'sk_x_'),
    fc.constantFrom('pk_live_', 'pk_test_', 'pk_x_'),
    body,
    body,
    fc.boolean(),
  ])(
    'no message ever contains a full key',
    (env, secretPrefix, publicPrefix, a, b, offline) => {
      const secret = `${secretPrefix}${a}`;
      const publicKey = `${publicPrefix}${b}`;
      const result = checkEnvironment({
        environment: env,
        offline,
        stripeSecretKey: secret,
        stripePublishableKey: publicKey,
        stripeAccountId: OTHER,
      });
      const message = messageOf(result);
      expect(result.ok).toBe(false);
      expect(message).not.toContain(secret);
      expect(message).not.toContain(publicKey);
      expect(message).not.toContain(a);
      expect(message).not.toContain(b);
    },
  );
});

describe('redactKey', () => {
  it.each([
    [fakeKey('sk_live_', 'FAKEFAKEFAKE1234'), 'sk_live_...1234'],
    [fakeKey('rk_test_', 'abcdefghij'), 'rk_test_...ghij'],
    ['pk_test_ab', 'pk_test_...'],
    ['junk', 'jun...'],
  ])('%s is shown as %s', (key, shown) => {
    expect(redactKey(key)).toBe(shown);
  });
});

describe('scrubKeys', () => {
  it('hides a webhook signing secret wherever it appears in a line', () => {
    const secret = fakeKey('whsec_', 'abcdefghij1234567890');
    const line = `endpoint created, secret ${secret}, done`;
    expect(scrubKeys(line)).toBe('endpoint created, secret whsec_..., done');
  });

  it('still hides an API key next to a signing secret', () => {
    const key = fakeKey('sk_test_', 'abcdefghij1234');
    const secret = fakeKey('whsec_', 'zzzzzzzz9999');
    expect(scrubKeys(`${key} ${secret}`)).toBe('sk_test_...1234 whsec_...');
  });
});
