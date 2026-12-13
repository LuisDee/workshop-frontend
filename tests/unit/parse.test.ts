import { test, fc } from '@fast-check/vitest';
import { describe, expect, it } from 'vitest';
import { parseEnvironment } from '../../src/env/parse';

const keyShaped = fc
  .tuple(
    fc.constantFrom(
      'sk_live_',
      'sk_test_',
      'rk_live_',
      'rk_test_',
      'pk_live_',
      'pk_test_',
      'rk_',
      'pk_',
    ),
    fc.stringMatching(/^[A-Za-z0-9]{16,40}$/),
  )
  .map(([prefix, body]) => ({ value: prefix + body, body }));

const messageOf = (raw: Record<string, string>) => {
  try {
    parseEnvironment(raw);
  } catch (error) {
    return (error as Error).message;
  }
  return undefined;
};

describe('parseEnvironment', () => {
  describe.each(['APP_ENV', 'OFFLINE'])('a key pasted into %s', (variable) => {
    test.prop([keyShaped])(
      'is refused without echoing the key',
      ({ value, body }) => {
        const message = messageOf({ [variable]: value });
        expect(message).toEqual(expect.any(String));
        expect(message).toContain(variable);
        expect(message).not.toContain(value);
        expect(message).not.toContain(body);
      },
    );
  });

  it('valid values parse to the expected config', () => {
    expect(
      parseEnvironment({
        APP_ENV: 'production',
        OFFLINE: 'false',
        STRIPE_ACCOUNT_ID: 'acct_1',
      }),
    ).toEqual({
      environment: 'production',
      offline: false,
      stripeSecretKey: undefined,
      stripePublishableKey: undefined,
      stripeAccountId: 'acct_1',
    });
    expect(parseEnvironment({})).toMatchObject({
      environment: 'development',
      offline: true,
    });
  });

  it('an ordinary invalid value still throws', () => {
    expect(() => parseEnvironment({ APP_ENV: 'staging' })).toThrow(/APP_ENV/);
    expect(() => parseEnvironment({ OFFLINE: 'maybe' })).toThrow(/OFFLINE/);
  });
});
