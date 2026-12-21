import { fakeKey } from './fake-keys';
import { describe, expect, it } from 'vitest';
import {
  Refused,
  assertSafeKey,
  assertSafeSite,
  redact,
} from '../../scripts/lib/sandbox-run/safety.mjs';

const SANDBOX =
  'https://sandbox-workshop-frontend.luisdeburnaybastos.workers.dev';
function refusal(fn: () => void): string {
  try {
    fn();
  } catch (error) {
    return error instanceof Refused ? error.message : 'wrong error type';
  }
  return 'did not refuse';
}

const TEST_KEY = fakeKey('sk_test_', '51AbCdEfGhIjKlMnOp');

describe('the key the sandbox run accepts', () => {
  it('takes a test secret key and a test restricted key', () => {
    expect(assertSafeKey({ STRIPE_SECRET_KEY: TEST_KEY })).toBe(TEST_KEY);
    expect(
      assertSafeKey({
        STRIPE_SECRET_KEY: fakeKey('rk_test_', '51AbCdEfGhIjKlMnOp'),
      }),
    ).toBe(fakeKey('rk_test_', '51AbCdEfGhIjKlMnOp'));
  });

  it.each([
    fakeKey('sk_live_', '51AbCdEfGhIjKlMnOp'),
    fakeKey('rk_live_', '51AbCdEfGhIjKlMnOp'),
  ])('refuses the live key %s and never prints it', (key) => {
    const said = refusal(() => {
      assertSafeKey({ STRIPE_SECRET_KEY: key });
    });
    expect(said).toMatch(/live key/);
    expect(said).not.toContain(key);
  });

  it.each([
    undefined,
    '',
    fakeKey('pk_test_', '51AbCdEfGhIjKlMnOp'),
    'whsec_abcdefghijkl',
    'sk_test_',
    fakeKey('xsk_test_', '51AbCdEfGhIjKlMnOp'),
  ])('refuses %j as not a test key', (key) => {
    expect(() => assertSafeKey({ STRIPE_SECRET_KEY: key })).toThrow(Refused);
  });
});

describe('the site the sandbox run accepts', () => {
  it('takes the sandbox host over https and a localhost preview', () => {
    expect(assertSafeSite(`${SANDBOX}/`, SANDBOX)).toBe(SANDBOX);
    expect(assertSafeSite('http://localhost:4321', SANDBOX)).toBe(
      'http://localhost:4321',
    );
    expect(assertSafeSite('http://127.0.0.1:8787/', SANDBOX)).toBe(
      'http://127.0.0.1:8787',
    );
  });

  it.each([
    'https://workshop.example',
    `${SANDBOX}.evil.com`,
    'https://evil.sandbox-workshop-frontend.luisdeburnaybastos.workers.dev',
    'https://sandbox-workshop-frontend.luisdeburnaybastos.workers.dev.',
    'http://sandbox-workshop-frontend.luisdeburnaybastos.workers.dev',
    `https://user:pw@sandbox-workshop-frontend.luisdeburnaybastos.workers.dev`,
    'https://sandbox-workshop-frontend.luisdeburnaybastos.workers.dev@evil.com',
    'https://evil.com/sandbox-workshop-frontend.luisdeburnaybastos.workers.dev',
    'https://evil.com#@sandbox-workshop-frontend.luisdeburnaybastos.workers.dev',
    'https://localhost:4321',
    'http://localhost.evil.com',
    'http://0.0.0.0:4321',
    'ftp://localhost',
    'not a url',
    '',
  ])('refuses %j before any request', (site) => {
    expect(() => assertSafeSite(site, SANDBOX)).toThrow(Refused);
  });
});

describe('redaction', () => {
  it('masks keys, listed secrets and the longest secret first', () => {
    const text = `key ${TEST_KEY} code SAVE100 more SAVE100OFF mail delivered+abc123@resend.dev`;
    const out = redact(text, [
      'SAVE100',
      'SAVE100OFF',
      'delivered+abc123@resend.dev',
    ]);
    expect(out).not.toMatch(/sk_test|SAVE100|abc123/);
    expect(out).toContain('[key]');
  });

  it('keeps a Stripe refund id and masks the Resend key by its exact value', () => {
    const resendKey = 're_ResendKeyValue123';
    const out = redact(`refund re_3QabcdefGHIJ12345 made with ${resendKey}`, [
      resendKey,
    ]);
    expect(out).toContain('re_3QabcdefGHIJ12345');
    expect(out).not.toContain(resendKey);
  });

  it.each(['sk_test_', 'sk_live_', 'rk_test_', 'rk_live_'])(
    'still masks a %s key',
    (prefix) => {
      expect(redact(`k ${fakeKey(prefix, '51AbCdEfGhIjKl')} end`, [])).toBe(
        'k [key] end',
      );
    },
  );
});
