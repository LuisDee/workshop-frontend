import { isAppEnvironment, parseApiHost } from '../env/guard';
import type { EmailMode } from './ports';

declare const brand: unique symbol;
export type EmailAddress = string & { readonly [brand]: 'EmailAddress' };
export type ResendApiKey = string & { readonly [brand]: 'ResendApiKey' };

export interface RawEmailEnv {
  readonly EMAIL_MODE?: string | undefined;
  readonly RESEND_API_KEY?: string | undefined;
  readonly EMAIL_FROM?: string | undefined;
  readonly EMAIL_REPLY_TO?: string | undefined;
  readonly ORGANISER_EMAILS?: string | undefined;
  readonly MAILPIT_URL?: string | undefined;
  readonly APP_ENV?: string | undefined;
}

export type EmailConfig =
  | { readonly mode: 'off' }
  | {
      readonly mode: 'resend';
      readonly apiKey: ResendApiKey;
      readonly from: EmailAddress;
      readonly replyTo: EmailAddress | null;
    }
  | {
      readonly mode: 'catcher';
      readonly url: URL;
      readonly from: EmailAddress;
      readonly replyTo: EmailAddress | null;
    };

export interface Organisers {
  /** Empty when the value is unset or any entry is unusable. */
  readonly organisers: readonly EmailAddress[];
  /** Names the entry number, never the value. */
  readonly organiserProblem: string | null;
}

export type EmailConfigResult =
  | {
      readonly ok: true;
      readonly config: EmailConfig;
      readonly organisers: readonly EmailAddress[];
      readonly organiserProblem: string | null;
    }
  | { readonly ok: false; readonly message: string };

const MODES: readonly EmailMode[] = ['off', 'resend', 'catcher'];
const RESEND_KEY = /^re_[A-Za-z0-9_-]+$/;
const RESEND_KEY_ANYWHERE = /re_[A-Za-z0-9_-]+/g;
const PLAIN_ADDRESS = /^[^\s@<>(),;:"\\[\]]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const MAX_ADDRESS = 254;

const refuse = (message: string): EmailConfigResult => ({
  ok: false,
  message: `email config: ${message}`,
});

const accept = (config: EmailConfig, raw: RawEmailEnv): EmailConfigResult => ({
  ok: true,
  config,
  ...parseOrganisers(raw.ORGANISER_EMAILS),
});

const isMode = (value: string): value is EmailMode =>
  (MODES as readonly string[]).includes(value);

const shown = (value: string): string =>
  JSON.stringify(value.replace(RESEND_KEY_ANYWHERE, 're_...').slice(0, 30));

const given = (value: string | undefined): string | undefined =>
  value === undefined || value === '' ? undefined : value;

const isAddress = (value: string): value is EmailAddress =>
  value.length <= MAX_ADDRESS && PLAIN_ADDRESS.test(value);

export const MAX_ORGANISERS = 10;

export function parseOrganisers(value: string | undefined): Organisers {
  const none = (problem: string | null): Organisers => ({
    organisers: [],
    organiserProblem: problem,
  });
  const text = given(value);
  if (text === undefined) return none(null);
  const entries = text
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry !== '');
  const unusable = entries.findIndex((entry) => !isAddress(entry));
  if (unusable !== -1) {
    return none(
      `ORGANISER_EMAILS entry ${String(unusable + 1)} must be one plain address such as name@example.com, with no name part, space or line break`,
    );
  }
  const seen = new Set<string>();
  const unique = entries.filter((entry) => {
    const key = entry.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (unique.length > MAX_ORGANISERS) {
    return none(
      `ORGANISER_EMAILS lists ${String(unique.length)} addresses, at most ${String(MAX_ORGANISERS)} are accepted`,
    );
  }
  return { organisers: unique as EmailAddress[], organiserProblem: null };
}

type Parsed<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly result: EmailConfigResult };

function address(name: string, value: string): Parsed<EmailAddress> {
  if (!isAddress(value)) {
    return {
      ok: false,
      result: refuse(
        `${name} must be one plain address such as name@example.com, with no name part, space or line break`,
      ),
    };
  }
  return { ok: true, value };
}

function addresses(
  raw: RawEmailEnv,
  production: boolean,
): Parsed<{ from: EmailAddress; replyTo: EmailAddress | null }> {
  const rawFrom = given(raw.EMAIL_FROM);
  if (rawFrom === undefined) {
    return { ok: false, result: refuse('EMAIL_FROM is missing') };
  }
  const from = address('EMAIL_FROM', rawFrom);
  if (!from.ok) return from;
  if (production && from.value.toLowerCase().endsWith('@resend.dev')) {
    return {
      ok: false,
      result: refuse(
        'EMAIL_FROM may not end in @resend.dev when APP_ENV is production',
      ),
    };
  }
  const rawReply = given(raw.EMAIL_REPLY_TO);
  if (rawReply === undefined) {
    return { ok: true, value: { from: from.value, replyTo: null } };
  }
  const replyTo = address('EMAIL_REPLY_TO', rawReply);
  if (!replyTo.ok) return replyTo;
  return { ok: true, value: { from: from.value, replyTo: replyTo.value } };
}

function catcherUrl(value: string | undefined): Parsed<URL> {
  const text = given(value);
  if (text === undefined) {
    return { ok: false, result: refuse('MAILPIT_URL is missing') };
  }
  const url = URL.parse(text);
  const loopback =
    url !== null &&
    url.protocol === 'http:' &&
    url.username === '' &&
    url.password === '' &&
    url.pathname === '/' &&
    url.search === '' &&
    url.hash === '' &&
    parseApiHost(url.host) !== undefined;
  if (!loopback) {
    return {
      ok: false,
      result: refuse(
        'MAILPIT_URL accepts only http://127.0.0.1 or http://localhost with an optional port and no path',
      ),
    };
  }
  return { ok: true, value: url };
}

export function parseEmailConfig(raw: RawEmailEnv): EmailConfigResult {
  const modeText = given(raw.EMAIL_MODE);
  if (modeText === undefined || modeText === 'off') {
    return accept({ mode: 'off' }, raw);
  }
  if (!isMode(modeText)) {
    return refuse(
      `EMAIL_MODE accepts only off, resend or catcher, got ${shown(modeText)}`,
    );
  }
  const environment = given(raw.APP_ENV);
  if (environment !== undefined && !isAppEnvironment(environment)) {
    return refuse(
      `APP_ENV is not a known environment, got ${shown(environment)}`,
    );
  }
  const production = environment === 'production';
  const parsedAddresses = addresses(raw, production);

  if (modeText === 'catcher') {
    if (production) {
      return refuse('EMAIL_MODE catcher is refused when APP_ENV is production');
    }
    const url = catcherUrl(raw.MAILPIT_URL);
    if (!url.ok) return url.result;
    if (!parsedAddresses.ok) return parsedAddresses.result;
    return accept(
      {
        mode: 'catcher',
        url: url.value,
        ...parsedAddresses.value,
      },
      raw,
    );
  }

  const key = given(raw.RESEND_API_KEY);
  if (key === undefined) {
    return refuse('RESEND_API_KEY is missing');
  }
  if (!RESEND_KEY.test(key)) {
    return refuse(
      'RESEND_API_KEY is not shaped like a Resend key (re_ then letters, digits, _ or -, no space)',
    );
  }
  if (!parsedAddresses.ok) return parsedAddresses.result;
  return accept(
    {
      mode: 'resend',
      apiKey: key as ResendApiKey,
      ...parsedAddresses.value,
    },
    raw,
  );
}
