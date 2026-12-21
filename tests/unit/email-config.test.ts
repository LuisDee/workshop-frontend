import { describe, expect, it } from 'vitest';
import { parseEmailConfig, type RawEmailEnv } from '../../src/email/config';
import { fakeKey } from './fake-keys';

const KEY = fakeKey('re_', 'UnitTestOnly_key-0123456789');
const FROM = 'tickets@example.com';

const resend = (changes: RawEmailEnv = {}): RawEmailEnv => ({
  EMAIL_MODE: 'resend',
  RESEND_API_KEY: KEY,
  EMAIL_FROM: FROM,
  APP_ENV: 'development',
  ...changes,
});

const catcher = (changes: RawEmailEnv = {}): RawEmailEnv => ({
  EMAIL_MODE: 'catcher',
  MAILPIT_URL: 'http://127.0.0.1:8025',
  EMAIL_FROM: FROM,
  APP_ENV: 'development',
  ...changes,
});

function refusal(raw: RawEmailEnv): string {
  const result = parseEmailConfig(raw);
  if (result.ok) throw new Error('expected a refusal');
  return result.message;
}

describe('email is off unless someone turns it on', () => {
  it.each([
    ['nothing set', {}],
    ['an empty mode', { EMAIL_MODE: '' }],
    ['off', { EMAIL_MODE: 'off' }],
    [
      'off with broken everything else',
      {
        EMAIL_MODE: 'off',
        RESEND_API_KEY: 'not a key',
        EMAIL_FROM: 'bad',
        MAILPIT_URL: 'https://evil.example',
        APP_ENV: 'nonsense',
      },
    ],
  ])('is off for %s', (_name, raw) => {
    expect(parseEmailConfig(raw)).toEqual({
      ok: true,
      config: { mode: 'off' },
      organisers: [],
      organiserProblem: null,
    });
  });

  it.each(['Resend', 'RESEND', 'on', 'true', ' resend', 'resend ', 'mailpit'])(
    'refuses the unknown mode %j instead of treating it as off',
    (mode) => {
      expect(refusal({ EMAIL_MODE: mode })).toContain('EMAIL_MODE');
    },
  );
});

describe('resend mode', () => {
  it('parses a complete setup, with and without a reply-to', () => {
    expect(parseEmailConfig(resend())).toEqual({
      ok: true,
      config: { mode: 'resend', apiKey: KEY, from: FROM, replyTo: null },
      organisers: [],
      organiserProblem: null,
    });
    expect(
      parseEmailConfig(resend({ EMAIL_REPLY_TO: 'steph@example.com' })),
    ).toMatchObject({
      ok: true,
      config: { replyTo: 'steph@example.com' },
    });
    expect(parseEmailConfig(resend({ EMAIL_REPLY_TO: '' }))).toMatchObject({
      ok: true,
      config: { replyTo: null },
    });
  });

  it('works with no APP_ENV, which the Worker treats as development', () => {
    const raw = resend();
    expect(parseEmailConfig({ ...raw, APP_ENV: undefined }).ok).toBe(true);
  });

  it.each([
    ['a missing key', { RESEND_API_KEY: undefined }, 'RESEND_API_KEY'],
    ['an empty key', { RESEND_API_KEY: '' }, 'RESEND_API_KEY'],
    [
      'a key without the re_ prefix',
      { RESEND_API_KEY: 'sk_test_abc' },
      'RESEND_API_KEY',
    ],
    [
      'a key that is only the prefix',
      { RESEND_API_KEY: 're_' },
      'RESEND_API_KEY',
    ],
    [
      'a key with a space',
      { RESEND_API_KEY: fakeKey('re_', 'abc def') },
      'RESEND_API_KEY',
    ],
    [
      'a key with a line break',
      { RESEND_API_KEY: fakeKey('re_', 'abc\nx') },
      'RESEND_API_KEY',
    ],
    [
      'a key with a trailing space',
      { RESEND_API_KEY: `${KEY} ` },
      'RESEND_API_KEY',
    ],
    [
      'a key with a symbol',
      { RESEND_API_KEY: fakeKey('re_', 'abc$') },
      'RESEND_API_KEY',
    ],
    ['a missing From', { EMAIL_FROM: undefined }, 'EMAIL_FROM'],
    ['an empty From', { EMAIL_FROM: '' }, 'EMAIL_FROM'],
    [
      'a From with a display name',
      { EMAIL_FROM: 'Steph <a@example.com>' },
      'EMAIL_FROM',
    ],
    ['a From that is not an address', { EMAIL_FROM: 'steph' }, 'EMAIL_FROM'],
    [
      'a From with two addresses',
      { EMAIL_FROM: 'a@example.com,b@example.com' },
      'EMAIL_FROM',
    ],
    [
      'a From with a line break',
      { EMAIL_FROM: 'a@example.com\nBcc: x@example.com' },
      'EMAIL_FROM',
    ],
    [
      'a From with a carriage return',
      { EMAIL_FROM: 'a@example.com\rBcc: x@example.com' },
      'EMAIL_FROM',
    ],
    ['a From with a space', { EMAIL_FROM: 'a b@example.com' }, 'EMAIL_FROM'],
    [
      'a reply-to with a line break',
      { EMAIL_REPLY_TO: 'a@example.com\nBcc: x@example.com' },
      'EMAIL_REPLY_TO',
    ],
    [
      'a reply-to with a display name',
      { EMAIL_REPLY_TO: 'Steph <a@example.com>' },
      'EMAIL_REPLY_TO',
    ],
    ['an unknown APP_ENV', { APP_ENV: 'Production' }, 'APP_ENV'],
  ])('refuses %s and names the variable', (_name, changes, variable) => {
    expect(refusal(resend(changes))).toContain(variable);
  });

  it('refuses a resend.dev From in production, in any letter case, and allows it elsewhere', () => {
    for (const from of ['onboarding@resend.dev', 'Onboarding@RESEND.DEV']) {
      expect(
        refusal(resend({ APP_ENV: 'production', EMAIL_FROM: from })),
      ).toContain('@resend.dev');
      for (const environment of ['development', 'preview', 'test']) {
        expect(
          parseEmailConfig(resend({ APP_ENV: environment, EMAIL_FROM: from }))
            .ok,
        ).toBe(true);
      }
    }
    expect(
      parseEmailConfig(resend({ APP_ENV: 'production', EMAIL_FROM: FROM })).ok,
    ).toBe(true);
  });
});

describe('catcher mode', () => {
  it.each([
    ['http://127.0.0.1:8025', 'http://127.0.0.1:8025/'],
    ['http://127.0.0.1', 'http://127.0.0.1/'],
    ['http://localhost:8025', 'http://localhost:8025/'],
    ['http://localhost:8025/', 'http://localhost:8025/'],
  ])('parses the loopback address %s', (given, href) => {
    const result = parseEmailConfig(catcher({ MAILPIT_URL: given }));
    expect(result).toMatchObject({
      ok: true,
      config: { mode: 'catcher', from: FROM },
    });
    const parsed =
      result.ok && result.config.mode === 'catcher'
        ? result.config.url.href
        : 'not a catcher';
    expect(parsed).toBe(href);
  });

  it('needs no key', () => {
    expect(parseEmailConfig(catcher({ RESEND_API_KEY: undefined })).ok).toBe(
      true,
    );
  });

  it.each([
    'https://127.0.0.1:8025',
    'http://example.com:8025',
    'http://192.168.1.5:8025',
    'http://0.0.0.0:8025',
    'http://[::1]:8025',
    'http://127.0.0.1.example.com',
    'http://localhost.example.com',
    'http://user:pw@127.0.0.1:8025',
    'http://127.0.0.1:8025/api',
    'http://127.0.0.1:8025/?x=1',
    'http://127.0.0.1:99999',
    'http://127.0.0.1:0',
    '127.0.0.1:8025',
    'not a url',
    '',
  ])('refuses the address %j', (url) => {
    expect(refusal(catcher({ MAILPIT_URL: url }))).toContain('MAILPIT_URL');
  });

  it('names MAILPIT_URL when it is missing', () => {
    expect(refusal(catcher({ MAILPIT_URL: undefined }))).toContain(
      'MAILPIT_URL',
    );
  });

  it('is refused when APP_ENV is production, even with a loopback address', () => {
    expect(refusal(catcher({ APP_ENV: 'production' }))).toContain('production');
  });

  it('is refused for an unknown APP_ENV, so a typo does not slip past the production rule', () => {
    expect(refusal(catcher({ APP_ENV: 'prod' }))).toContain('APP_ENV');
  });

  it('checks the From address too', () => {
    expect(
      refusal(catcher({ EMAIL_FROM: 'a@example.com\nBcc: x@example.com' })),
    ).toContain('EMAIL_FROM');
    expect(refusal(catcher({ EMAIL_FROM: undefined }))).toContain('EMAIL_FROM');
  });
});

describe('no refusal prints a key', () => {
  it('never carries a Resend key, even from the wrong variable', () => {
    const raws: RawEmailEnv[] = [
      resend({ EMAIL_FROM: KEY }),
      resend({ EMAIL_REPLY_TO: KEY }),
      resend({ RESEND_API_KEY: `${KEY} with space` }),
      resend({ RESEND_API_KEY: `${KEY}\n` }),
      { EMAIL_MODE: KEY },
      resend({ APP_ENV: KEY }),
      catcher({ MAILPIT_URL: KEY }),
      catcher({ EMAIL_FROM: KEY }),
    ];
    for (const raw of raws) {
      const message = refusal(raw);
      expect(message).not.toContain(KEY);
      expect(message).not.toContain('UnitTestOnly');
    }
  });

  it('names a refusal for an unknown mode in a way that helps', () => {
    expect(refusal({ EMAIL_MODE: 'smtp' })).toBe(
      'email config: EMAIL_MODE accepts only off, resend or catcher, got "smtp"',
    );
  });
});

describe('who gets the booking notice', () => {
  const organisers = (value: string | undefined) => {
    const result = parseEmailConfig(resend({ ORGANISER_EMAILS: value }));
    if (!result.ok) throw new Error('the config must not be refused');
    return result;
  };

  it.each([
    ['one address', 'steph@example.com', ['steph@example.com']],
    [
      'two addresses',
      'steph@example.com,deja@example.com',
      ['steph@example.com', 'deja@example.com'],
    ],
    [
      'spaces around each entry',
      '  steph@example.com ,\tdeja@example.com  ',
      ['steph@example.com', 'deja@example.com'],
    ],
    [
      'a trailing comma and empty entries',
      'steph@example.com,, ,deja@example.com,',
      ['steph@example.com', 'deja@example.com'],
    ],
    [
      'a repeated address in another case',
      'steph@example.com,Steph@Example.com,deja@example.com',
      ['steph@example.com', 'deja@example.com'],
    ],
  ])('reads %s', (_name, value, expected) => {
    expect(organisers(value)).toMatchObject({
      organisers: expected,
      organiserProblem: null,
    });
  });

  it.each([undefined, '', '   ', ' , '])(
    'means nobody for %j, and that is not a problem',
    (value) => {
      expect(organisers(value)).toMatchObject({
        organisers: [],
        organiserProblem: null,
      });
    },
  );

  it('accepts ten addresses and refuses eleven as a whole', () => {
    const list = (n: number) =>
      Array.from({ length: n }, (_, i) => `o${String(i)}@example.com`).join(
        ',',
      );
    expect(organisers(list(10)).organisers).toHaveLength(10);
    expect(organisers(list(11))).toMatchObject({ organisers: [] });
    expect(organisers(list(11)).organiserProblem).toContain('at most 10');
  });

  it.each([
    ['a name part', 'steph@example.com,Deja <deja@example.com>', 2],
    ['no at sign', 'steph@example.com,deja.example.com', 2],
    ['a space inside', 'steph@example.com,de ja@example.com', 2],
    ['a semicolon list', 'steph@example.com;deja@example.com', 1],
  ])(
    'makes the whole list unusable for %s and names the entry number',
    (_name, value, entry) => {
      const result = organisers(value);
      expect(result.organisers).toEqual([]);
      expect(result.organiserProblem).toContain(`entry ${String(entry)}`);
    },
  );

  it('never puts an address in the problem text', () => {
    const value = 'steph@example.com,not-an-address-secret-value';
    const { organiserProblem } = organisers(value);
    expect(organiserProblem).not.toContain('secret-value');
    expect(organiserProblem).not.toContain('steph');
  });

  it('does not refuse the config, so confirmations keep going', () => {
    const result = parseEmailConfig(resend({ ORGANISER_EMAILS: 'broken' }));
    expect(result).toMatchObject({
      ok: true,
      config: { mode: 'resend' },
      organisers: [],
    });
  });

  it('reads the same list in catcher mode', () => {
    expect(
      parseEmailConfig(catcher({ ORGANISER_EMAILS: 'steph@example.com' })),
    ).toMatchObject({ ok: true, organisers: ['steph@example.com'] });
  });

  it('is off, with no recipients, whatever the list says', () => {
    expect(
      parseEmailConfig({
        EMAIL_MODE: 'off',
        ORGANISER_EMAILS: 'steph@example.com',
      }),
    ).toMatchObject({ config: { mode: 'off' } });
  });
});
