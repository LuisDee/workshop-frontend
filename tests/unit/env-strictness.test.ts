import { describe, expect, it } from 'vitest';
import { checkEnvironment, type EnvironmentConfig } from '../../src/env/guard';
import { parseEnvironment } from '../../src/env/parse';
import { fakeKey } from './fake-keys';

const PINNED = 'acct_1Uot77PUNjop5cR2';
const BODY = 'FAKEFAKE1234wxyz';
const SECRET = fakeKey('sk_test_', BODY);
const PUBLISHABLE = fakeKey('pk_test_', BODY);

const complete: EnvironmentConfig = {
  environment: 'test',
  offline: false,
  stripeSecretKey: SECRET,
  stripePublishableKey: PUBLISHABLE,
  stripeAccountId: PINNED,
};

describe('OFFLINE accepts only the exact words "true" and "false"', () => {
  it.each([
    ['true', true],
    ['false', false],
  ])('%j parses to %s', (value, offline) => {
    expect(parseEnvironment({ OFFLINE: value }).offline).toBe(offline);
  });

  it.each(['TRUE', 'True', 'FALSE', ' true ', 'true\n', ' false', '1', '0'])(
    '%j is refused and the error names OFFLINE',
    (value) => {
      expect(() => parseEnvironment({ OFFLINE: value })).toThrow(/OFFLINE/);
    },
  );
});

describe('APP_ENV accepts only the exact lowercase names', () => {
  it.each(['production', 'preview', 'development', 'test'])(
    '%j parses to itself',
    (value) => {
      expect(parseEnvironment({ APP_ENV: value }).environment).toBe(value);
    },
  );

  it.each([
    'Production',
    'PRODUCTION',
    'Preview',
    'TEST',
    ' production',
    'production ',
    'production\n',
  ])('%j is refused and the error names APP_ENV', (value) => {
    expect(() => parseEnvironment({ APP_ENV: value })).toThrow(/APP_ENV/);
  });
});

describe('an empty variable counts as unset', () => {
  it('APP_ENV="" gives development, as when it is missing', () => {
    expect(parseEnvironment({ APP_ENV: '' }).environment).toBe('development');
    expect(parseEnvironment({}).environment).toBe('development');
  });

  it('OFFLINE="" gives offline, as when it is missing', () => {
    expect(parseEnvironment({ OFFLINE: '' }).offline).toBe(true);
    expect(parseEnvironment({}).offline).toBe(true);
  });

  it.each([
    'STRIPE_SECRET_KEY',
    'STRIPE_PUBLISHABLE_KEY',
    'STRIPE_ACCOUNT_ID',
  ] as const)('%s="" parses to undefined, like a missing one', (name) => {
    const parsed = parseEnvironment({ [name]: '' });
    expect(parsed).toEqual(parseEnvironment({}));
    expect(parsed).toEqual({
      environment: 'development',
      offline: true,
      stripeSecretKey: undefined,
      stripePublishableKey: undefined,
      stripeAccountId: undefined,
    });
  });

  it('a set value is kept next to the empty ones', () => {
    expect(
      parseEnvironment({
        STRIPE_SECRET_KEY: '',
        STRIPE_PUBLISHABLE_KEY: PUBLISHABLE,
      }),
    ).toMatchObject({
      stripeSecretKey: undefined,
      stripePublishableKey: PUBLISHABLE,
    });
  });
});

describe('values are kept as given, never trimmed', () => {
  it.each([
    ['STRIPE_SECRET_KEY', 'stripeSecretKey', ` ${SECRET} `],
    ['STRIPE_SECRET_KEY', 'stripeSecretKey', `${SECRET}\n`],
    ['STRIPE_PUBLISHABLE_KEY', 'stripePublishableKey', ` ${PUBLISHABLE}`],
    ['STRIPE_PUBLISHABLE_KEY', 'stripePublishableKey', `${PUBLISHABLE}\r\n`],
    ['STRIPE_ACCOUNT_ID', 'stripeAccountId', ` ${PINNED}`],
  ] as const)('%s keeps %j exactly', (variable, field, value) => {
    expect(parseEnvironment({ [variable]: value })[field]).toBe(value);
  });

  it.each([
    ['STRIPE_SECRET_KEY', 'stripeSecretKey', SECRET],
    ['STRIPE_PUBLISHABLE_KEY', 'stripePublishableKey', PUBLISHABLE],
    ['STRIPE_ACCOUNT_ID', 'stripeAccountId', PINNED],
  ] as const)(
    '%s without whitespace passes through',
    (variable, field, value) => {
      expect(parseEnvironment({ [variable]: value })[field]).toBe(value);
    },
  );

  it.each([
    [
      'secret key, padded',
      { STRIPE_SECRET_KEY: ` ${SECRET} ` },
      'secret-key-mode',
    ],
    [
      'secret key, trailing newline',
      { STRIPE_SECRET_KEY: `${SECRET}\n` },
      'secret-key-mode',
    ],
    [
      'publishable key, padded',
      { STRIPE_PUBLISHABLE_KEY: ` ${PUBLISHABLE} ` },
      'public-key-mode',
    ],
    [
      'publishable key, trailing newline',
      { STRIPE_PUBLISHABLE_KEY: `${PUBLISHABLE}\n` },
      'public-key-mode',
    ],
  ] as const)(
    'a %s reaches the guard untrimmed and is refused',
    (_label, raw, rule) => {
      const result = checkEnvironment(
        parseEnvironment({ APP_ENV: 'test', ...raw }),
      );
      expect(result).toMatchObject({ ok: false, rule });
    },
  );

  it('the same keys without whitespace are accepted', () => {
    expect(
      checkEnvironment(
        parseEnvironment({
          APP_ENV: 'test',
          STRIPE_SECRET_KEY: SECRET,
          STRIPE_PUBLISHABLE_KEY: PUBLISHABLE,
        }),
      ),
    ).toEqual({ ok: true });
  });
});

describe('the guard treats an empty value as missing', () => {
  it.each([
    ['stripeSecretKey', 'STRIPE_SECRET_KEY'],
    ['stripeAccountId', 'STRIPE_ACCOUNT_ID'],
  ] as const)(
    'online with only %s empty fails required-when-online and names %s',
    (field, variable) => {
      const result = checkEnvironment({ ...complete, [field]: '' });
      expect(result).toMatchObject({ ok: false, rule: 'required-when-online' });
      expect(result).toMatchObject({
        message: expect.stringContaining(variable) as unknown,
      });
    },
  );

  it('online with no publishable key (empty or missing) is accepted', () => {
    expect(checkEnvironment({ ...complete, stripePublishableKey: '' })).toEqual(
      { ok: true },
    );
    expect(
      checkEnvironment({ ...complete, stripePublishableKey: undefined }),
    ).toEqual({ ok: true });
  });

  it('online with a live publishable key in preview is still refused', () => {
    expect(
      checkEnvironment({
        ...complete,
        environment: 'preview',
        stripePublishableKey: `pk_live_${BODY}`,
      }),
    ).toMatchObject({ ok: false, rule: 'public-key-mode' });
  });

  it('online with the secret key and account id empty names both', () => {
    const result = checkEnvironment({
      ...complete,
      stripeSecretKey: '',
      stripePublishableKey: '',
      stripeAccountId: '',
    });
    expect(result).toMatchObject({ ok: false, rule: 'required-when-online' });
    expect(result).toMatchObject({
      message: expect.stringMatching(
        /STRIPE_SECRET_KEY, STRIPE_ACCOUNT_ID are missing/,
      ) as unknown,
    });
  });

  it.each([
    'stripeSecretKey',
    'stripePublishableKey',
    'stripeAccountId',
  ] as const)('offline with only %s empty is accepted', (field) => {
    expect(
      checkEnvironment({ ...complete, offline: true, [field]: '' }),
    ).toEqual({ ok: true });
  });

  it('offline with all three empty is accepted', () => {
    expect(
      checkEnvironment({
        environment: 'test',
        offline: true,
        stripeSecretKey: '',
        stripePublishableKey: '',
        stripeAccountId: '',
      }),
    ).toEqual({ ok: true });
  });

  it('online with all three filled in is accepted', () => {
    expect(checkEnvironment(complete)).toEqual({ ok: true });
  });
});
