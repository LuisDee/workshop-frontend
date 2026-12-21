import { describe, expect, it } from 'vitest';
import config from '../../cloudflare.config';
import {
  DEFAULT_ENTRY_MISSING,
  DEFAULT_SETTINGS_ENTRIES,
  EMAIL_ENTRY_MISSING,
  SETTING_NAMES,
  WEBHOOK_ENTRY_MISSING,
  webhookSecretFrom,
  passFailureNotFound,
  valuesToHide,
  hideValues,
  loadSettings,
  settingsEntriesFrom,
  secretsFileText,
} from '../../scripts/lib/preview-settings.mjs';

const DOOR = {
  ACCESS_TEAM_DOMAIN: 'https://example.cloudflareaccess.com',
  ACCESS_AUDIENCE: 'fake-audience-0123456789abcdef',
  ACCESS_ALLOWED_EMAILS: 'one@example.com,two@example.com',
};
const EMAIL = {
  EMAIL_MODE: 'resend',
  EMAIL_FROM: 'bookings@example.test',
  RESEND_API_KEY: 're_fakefakefake',
  ORGANISER_EMAILS: 'a@example.test,b@example.test',
};
const DOOR_ENTRY = 'cloudflare/workshop/door-list-access';
const EMAIL_ENTRY = 'resend/workshop/sandbox-email-settings';
const FIXED = {
  STRIPE_SECRET_KEY: 'rk_test_fake',
  STRIPE_ACCOUNT_ID: 'acct_fake',
  APP_ENV: 'preview',
};

const store =
  (entries: Record<string, string>) =>
  (entry: string): string | null =>
    entry in entries ? (entries[entry] ?? null) : null;

const run = (
  entries: Record<string, string>,
  env: Record<string, string | undefined> = {},
) => {
  const notices: string[] = [];
  const settings = loadSettings(
    settingsEntriesFrom(env),
    store(entries),
    (line) => notices.push(line),
  );
  return { settings, notices };
};

const errorOf = (act: () => unknown): string => {
  try {
    act();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error('expected the run to stop');
};

describe('which pass entries a preview deploy reads', () => {
  it('reads the door list entry, then the email entry, when nothing is set', () => {
    expect(settingsEntriesFrom({})).toEqual({
      entries: [DOOR_ENTRY, EMAIL_ENTRY],
      named: false,
    });
    expect(DEFAULT_SETTINGS_ENTRIES).toEqual([DOOR_ENTRY, EMAIL_ENTRY]);
  });

  it('treats an empty PREVIEW_SETTINGS_ENTRIES as not set', () => {
    expect(settingsEntriesFrom({ PREVIEW_SETTINGS_ENTRIES: '' }).named).toBe(
      false,
    );
  });

  it('reads the comma-separated list it is given and none of the defaults', () => {
    expect(
      settingsEntriesFrom({ PREVIEW_SETTINGS_ENTRIES: 'a/b, c/d ,' }),
    ).toEqual({ entries: ['a/b', 'c/d'], named: true });
  });
});

describe('the settings a preview deploy hands the Worker', () => {
  it('puts the three door list keys next to the Stripe values', () => {
    const { settings } = run({
      'cloudflare/workshop/door-list-access': JSON.stringify(DOOR),
    });
    expect(JSON.parse(secretsFileText(settings, FIXED))).toEqual({
      ...DOOR,
      ...FIXED,
      EMAIL_MODE: 'off',
    });
  });

  it('writes EMAIL_MODE off when no entry carries one, so cf drops a stale mode', () => {
    expect(
      (JSON.parse(secretsFileText({}, FIXED)) as Record<string, string>)
        .EMAIL_MODE,
    ).toBe('off');
  });

  it('lets the entry EMAIL_MODE win over the explicit off', () => {
    expect(
      (
        JSON.parse(secretsFileText({ EMAIL_MODE: 'resend' }, FIXED)) as Record<
          string,
          string
        >
      ).EMAIL_MODE,
    ).toBe('resend');
  });

  it('accepts STRIPE_WEBHOOK_SECRET in a settings entry', () => {
    const { settings } = run({
      'cloudflare/workshop/door-list-access': JSON.stringify({
        STRIPE_WEBHOOK_SECRET: 'whsec_fake',
      }),
    });
    expect(settings).toEqual({ STRIPE_WEBHOOK_SECRET: 'whsec_fake' });
  });

  it.each(['STRIPE_SECRET_KEY', 'STRIPE_ACCOUNT_ID', 'APP_ENV'])(
    'refuses %s inside a settings entry',
    (key) => {
      const message = errorOf(() =>
        run({
          'cloudflare/workshop/door-list-access': JSON.stringify({
            ...DOOR,
            [key]: 'value-that-must-not-print',
          }),
        }),
      );
      expect(message).toContain(key);
      expect(message).not.toContain('value-that-must-not-print');
    },
  );

  it('lets the Stripe values win even if the merge is handed a clashing key', () => {
    expect(
      (
        JSON.parse(secretsFileText({ APP_ENV: 'production' }, FIXED)) as Record<
          string,
          string
        >
      ).APP_ENV,
    ).toBe('preview');
  });

  it('refuses an unknown key and names the key, not the value', () => {
    const message = errorOf(() =>
      run({
        'cloudflare/workshop/door-list-access': JSON.stringify({
          ...DOOR,
          SOMETHING_ELSE: 'example-secret-value',
        }),
      }),
    );
    expect(message).toContain('SOMETHING_ELSE');
    expect(message).not.toContain('example-secret-value');
    expect(message).not.toContain(DOOR.ACCESS_AUDIENCE);
  });

  it('refuses a value that is not a string, without printing it', () => {
    const message = errorOf(() =>
      run({
        'cloudflare/workshop/door-list-access': JSON.stringify({
          ACCESS_AUDIENCE: 12345678,
          ACCESS_TEAM_DOMAIN: DOOR.ACCESS_TEAM_DOMAIN,
        }),
      }),
    );
    expect(message).toContain('ACCESS_AUDIENCE');
    expect(message).not.toContain('12345678');
    expect(message).not.toContain(DOOR.ACCESS_TEAM_DOMAIN);
  });

  it.each([
    ['an array', '["one@example.com"]'],
    ['a string', '"https://example.cloudflareaccess.com"'],
    ['null', 'null'],
    ['text that is not JSON', 'ACCESS_AUDIENCE=fake-audience-0123456789abcdef'],
  ])('refuses an entry that is %s, without printing it', (_name, text) => {
    const message = errorOf(() =>
      run({ 'cloudflare/workshop/door-list-access': text }),
    );
    expect(message).toContain('cloudflare/workshop/door-list-access');
    expect(message).not.toContain('example.cloudflareaccess.com');
    expect(message).not.toContain('fake-audience');
    expect(message).not.toContain('one@example.com');
  });
});

describe('the email settings entry', () => {
  it('hands the four email names to the Worker next to the door list keys', () => {
    const { settings, notices } = run({
      [DOOR_ENTRY]: JSON.stringify(DOOR),
      [EMAIL_ENTRY]: JSON.stringify(EMAIL),
    });
    expect(JSON.parse(secretsFileText(settings, FIXED))).toEqual({
      ...DOOR,
      ...EMAIL,
      ...FIXED,
    });
    expect(notices).toEqual([]);
  });

  it.each(['EMAIL_REPLY_TO', 'MAILPIT_URL', 'MADE_UP_NAME'])(
    'refuses %s in the email entry, without printing its value',
    (key) => {
      const message = errorOf(() =>
        run({
          [DOOR_ENTRY]: JSON.stringify(DOOR),
          [EMAIL_ENTRY]: JSON.stringify({
            ...EMAIL,
            [key]: 'value-that-must-not-print',
          }),
        }),
      );
      expect(message).toContain(key);
      expect(message).not.toContain('value-that-must-not-print');
    },
  );

  it('names only the four email settings besides the door list and webhook ones', () => {
    expect(SETTING_NAMES).toEqual(expect.arrayContaining(Object.keys(EMAIL)));
    expect(SETTING_NAMES).not.toContain('EMAIL_REPLY_TO');
    expect(SETTING_NAMES).not.toContain('MAILPIT_URL');
    expect(SETTING_NAMES).toHaveLength(8);
  });

  it('never prints an email value, nor one address from the organiser list', () => {
    const text = `from ${EMAIL.EMAIL_FROM} key ${EMAIL.RESEND_API_KEY} to a@example.test and ${EMAIL.ORGANISER_EMAILS} mode ${EMAIL.EMAIL_MODE}`;
    const hidden = hideValues(text, valuesToHide(EMAIL));
    expect(hidden).not.toContain('bookings@example.test');
    expect(hidden).not.toContain('re_fakefakefake');
    expect(hidden).not.toContain('a@example.test');
    expect(hidden).not.toContain('b@example.test');
    expect(hidden).not.toContain('resend');
  });
});

describe('an entry that does not exist', () => {
  it('prints the door list notice for a missing door entry and goes on', () => {
    const { settings, notices } = run({
      [EMAIL_ENTRY]: JSON.stringify(EMAIL),
    });
    expect(settings).toEqual(EMAIL);
    expect(notices).toEqual([DEFAULT_ENTRY_MISSING]);
    expect(DEFAULT_ENTRY_MISSING).toContain(
      'door list not configured on this preview',
    );
  });

  it('prints the email notice for a missing email entry and sends no email keys', () => {
    const { settings, notices } = run({
      [DOOR_ENTRY]: JSON.stringify(DOOR),
    });
    expect(settings).toEqual(DOOR);
    expect(notices).toEqual([EMAIL_ENTRY_MISSING]);
    expect(EMAIL_ENTRY_MISSING).toBe(
      'email not configured on this preview: no pass entry for its settings, so confirmation email stays off',
    );
  });

  it('prints both notices when neither entry exists', () => {
    const { settings, notices } = run({});
    expect(settings).toEqual({});
    expect(notices).toEqual([DEFAULT_ENTRY_MISSING, EMAIL_ENTRY_MISSING]);
  });

  it('stops the run for a missing entry the owner named', () => {
    const message = errorOf(() =>
      run({}, { PREVIEW_SETTINGS_ENTRIES: 'cloudflare/workshop/other' }),
    );
    expect(message).toContain('cloudflare/workshop/other');
  });
});

describe('the webhook signing secret from its raw pass entry', () => {
  const ENTRY = 'stripe/workshop/sandbox-webhook-secret';
  const read = (text: string | null) => () => text;

  it('sets STRIPE_WEBHOOK_SECRET from the first line', () => {
    const notices: string[] = [];
    expect(
      webhookSecretFrom(ENTRY, read('whsec_fake\nsecond line\n'), (l) =>
        notices.push(l),
      ),
    ).toEqual({ STRIPE_WEBHOOK_SECRET: 'whsec_fake' });
    expect(notices).toEqual([]);
  });

  it('prints a notice and sets nothing when the entry is missing', () => {
    const notices: string[] = [];
    expect(
      webhookSecretFrom(ENTRY, read(null), (l) => notices.push(l)),
    ).toEqual({});
    expect(notices).toEqual([WEBHOOK_ENTRY_MISSING]);
  });

  it('stops the run for an empty entry and names the entry', () => {
    expect(
      errorOf(() => webhookSecretFrom(ENTRY, read('\n'), () => undefined)),
    ).toContain(ENTRY);
  });

  it('refuses a first line that is not a signing secret and never prints it', () => {
    const message = errorOf(() =>
      webhookSecretFrom(ENTRY, read('rk_test_fake_value\n'), () => undefined),
    );
    expect(message).toContain(ENTRY);
    expect(message).not.toContain('rk_test_fake_value');
  });

  it('is the entry stripe:endpoint writes', async () => {
    const { SANDBOX_SECRET_ENTRY } =
      await import('../../src/stripe/pass-store');
    expect(SANDBOX_SECRET_ENTRY).toBe(ENTRY);
  });
});

describe('what a preview deploy may print', () => {
  it('hides every settings value wherever it appears', () => {
    const text = `audience ${DOOR.ACCESS_AUDIENCE} and ${DOOR.ACCESS_TEAM_DOMAIN}/x`;
    const hidden = hideValues(text, Object.values(DOOR));
    expect(hidden).not.toContain(DOOR.ACCESS_AUDIENCE);
    expect(hidden).not.toContain('example.cloudflareaccess.com');
    expect(hidden).toContain('audience');
  });

  it('hides one address printed alone from the allowed list', () => {
    const hidden = hideValues('denied two@example.com', valuesToHide(DOOR));
    expect(hidden).not.toContain('two@example.com');
  });

  it.each([
    ['resend', 'onboarding@resend.dev'],
    ['onboarding@resend.dev', 'resend'],
  ])('hides a long value that holds a short one, given %s then %s', (a, b) => {
    const hidden = hideValues('from onboarding@resend.dev now', [a, b]);
    expect(hidden).toBe('from [hidden] now');
  });

  it('leaves the text alone when a value is empty', () => {
    expect(hideValues('plain text', [''])).toBe('plain text');
  });
});

describe('the names a settings entry may carry', () => {
  it('are the Worker secrets cloudflare.config.ts declares, minus the ones the deploy owns', () => {
    const env = config({ isPreview: true, mode: 'production' }).worker.env;
    const declared = Object.entries(env)
      .filter(([, binding]) => (binding as { type: string }).type === 'secret')
      .map(([name]) => name)
      .filter(
        (name) =>
          !['STRIPE_SECRET_KEY', 'STRIPE_ACCOUNT_ID', 'APP_ENV'].includes(name),
      );
    expect([...SETTING_NAMES].sort()).toEqual(declared.sort());
  });
});

describe('telling a missing pass entry from another pass failure', () => {
  const ENTRY = 'stripe/workshop/sandbox-webhook-secret';

  it('returns null when the entry is not in the store', () => {
    expect(
      passFailureNotFound(
        ENTRY,
        `Error: ${ENTRY} is not in the password store.\n`,
      ),
    ).toBeNull();
  });

  it.each([
    ['gpg decryption failed', 'gpg: decryption failed: No secret key fake'],
    ['no agent or locked', 'gpg: can not connect to the agent fake'],
  ])('stops the deploy and names only the entry: %s', (_name, stderr) => {
    const message = errorOf(() => passFailureNotFound(ENTRY, stderr));
    expect(message).toContain(ENTRY);
    expect(message).not.toContain(stderr);
  });

  it('stops the deploy when stderr is empty', () => {
    expect(errorOf(() => passFailureNotFound(ENTRY, ''))).toContain(ENTRY);
  });

  it('does not take another entry being missing for this one', () => {
    expect(
      errorOf(() =>
        passFailureNotFound(
          ENTRY,
          'Error: other/entry is not in the password store.',
        ),
      ),
    ).toContain(ENTRY);
  });
});
