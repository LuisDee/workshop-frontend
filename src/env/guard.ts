export const APP_ENVIRONMENTS = [
  'production',
  'preview',
  'development',
  'test',
] as const;

export type AppEnvironment = (typeof APP_ENVIRONMENTS)[number];

export const isAppEnvironment = (value: string): value is AppEnvironment =>
  (APP_ENVIRONMENTS as readonly string[]).includes(value);

export interface EnvironmentConfig {
  readonly environment: AppEnvironment;
  readonly offline: boolean;
  readonly stripeSecretKey?: string | undefined;
  readonly stripePublishableKey?: string | undefined;
  readonly stripeAccountId?: string | undefined;
  readonly stripeApiHost?: string | undefined;
}

export type GuardResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly rule: RuleId; readonly message: string };

// Production is unpinned until launch.
export const PINNED_ACCOUNTS: Readonly<
  Record<AppEnvironment, string | undefined>
> = {
  production: undefined,
  preview: 'acct_1UlmcvDGJ9tJxXeB',
  development: 'acct_1UlmcvDGJ9tJxXeB',
  test: 'acct_1UlmcvDGJ9tJxXeB',
};

const SECRET_PREFIXES = {
  live: ['sk_live_', 'rk_live_'],
  test: ['sk_test_', 'rk_test_'],
} as const;
const PUBLIC_PREFIXES = { live: ['pk_live_'], test: ['pk_test_'] } as const;

export function redactKey(key: string): string {
  const prefix = /^[a-z]{2}_(live|test)_/.exec(key)?.[0] ?? key.slice(0, 3);
  const tail = key.length > prefix.length + 4 ? key.slice(-4) : '';
  return `${prefix}...${tail}`;
}

const KEY_SHAPE = /\b(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]+/g;
const WEBHOOK_SECRET_SHAPE = /\bwhsec_[A-Za-z0-9]+/g;

/** Redacts every key-shaped string and webhook signing secret, and the exact secret when it has another shape. */
export function scrubKeys(text: string, secret?: string): string {
  const scrubbed = text
    .replace(KEY_SHAPE, (match) => redactKey(match))
    .replace(WEBHOOK_SECRET_SHAPE, 'whsec_...');
  if (secret === undefined || secret === '') return scrubbed;
  return scrubbed.replaceAll(secret, redactKey(secret));
}

const modeOf = (environment: AppEnvironment) =>
  environment === 'production' ? 'live' : 'test';

function checkKeyMode(
  label: string,
  key: string | undefined,
  allowed: readonly string[],
  config: EnvironmentConfig,
): string | undefined {
  if (key === undefined || key === '') return undefined;
  if (/\s/.test(key)) {
    return `the ${label} contains whitespace, got ${redactKey(key)}`;
  }
  if (allowed.some((prefix) => key.startsWith(prefix))) return undefined;
  return `${config.environment} accepts only ${allowed.join(' or ')} ${label}s, got ${redactKey(key)}`;
}

const LOOPBACK_HOST = /^(127\.0\.0\.1|localhost)(?::(\d{1,5}))?$/;

export function parseApiHost(
  value: string,
): { readonly host: string; readonly port: number | undefined } | undefined {
  const match = LOOPBACK_HOST.exec(value);
  if (match === null) return undefined;
  const port = match[2] === undefined ? undefined : Number(match[2]);
  if (port !== undefined && (port < 1 || port > 65_535)) return undefined;
  return { host: match[1] ?? '', port };
}

function checkApiHost(config: EnvironmentConfig): string | undefined {
  const host = config.stripeApiHost;
  if (host === undefined || host === '') return undefined;
  if (parseApiHost(host) === undefined) {
    return `STRIPE_API_HOST accepts only 127.0.0.1 or localhost with an optional port, got ${JSON.stringify(host)}`;
  }
  if (config.environment === 'production') {
    return 'STRIPE_API_HOST is refused when APP_ENV is production';
  }
  const key = config.stripeSecretKey;
  if (
    key === undefined ||
    !SECRET_PREFIXES.test.some((p) => key.startsWith(p))
  ) {
    return `STRIPE_API_HOST needs a test secret key (sk_test_ or rk_test_), got ${key === undefined ? 'none' : redactKey(key)}`;
  }
  return undefined;
}

const RULES = [
  { id: 'api-host', check: checkApiHost },
  {
    id: 'secret-key-mode',
    check: (config: EnvironmentConfig) =>
      checkKeyMode(
        'secret key',
        config.stripeSecretKey,
        SECRET_PREFIXES[modeOf(config.environment)],
        config,
      ),
  },
  {
    id: 'public-key-mode',
    check: (config: EnvironmentConfig) =>
      checkKeyMode(
        'publishable key',
        config.stripePublishableKey,
        PUBLIC_PREFIXES[modeOf(config.environment)],
        config,
      ),
  },
  {
    id: 'account-pinned',
    check: (config: EnvironmentConfig) => {
      const pinned = PINNED_ACCOUNTS[config.environment];
      if (pinned === undefined) {
        return `no Stripe account is pinned for ${config.environment} yet, so it is refused until launch`;
      }
      const given = config.stripeAccountId;
      if (given === undefined || given === '' || given === pinned) {
        return undefined;
      }
      const shown = given.startsWith('acct_') ? given : redactKey(given);
      return `${config.environment} is pinned to ${pinned}, got ${shown}`;
    },
  },
  {
    id: 'required-when-online',
    check: (config: EnvironmentConfig) => {
      if (config.offline) return undefined;
      const missing = [
        ['STRIPE_SECRET_KEY', config.stripeSecretKey],
        ['STRIPE_ACCOUNT_ID', config.stripeAccountId],
      ]
        .filter(([, value]) => value === undefined || value === '')
        .map(([name]) => name);
      if (missing.length === 0) return undefined;
      return `OFFLINE is off but ${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} missing`;
    },
  },
] as const;

export type RuleId = (typeof RULES)[number]['id'];

export function checkEnvironment(config: EnvironmentConfig): GuardResult {
  for (const { id, check } of RULES) {
    const message = check(config);
    if (message !== undefined) {
      return {
        ok: false,
        rule: id,
        message: `environment guard: rule "${id}" broken: ${message}`,
      };
    }
  }
  return { ok: true };
}
