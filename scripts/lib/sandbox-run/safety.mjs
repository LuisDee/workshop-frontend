export class Refused extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = 'Refused';
  }
}

const TEST_KEY = /^(?:sk|rk)_test_[A-Za-z0-9_]{8,}$/;
const LIVE_KEY = /^(?:sk|rk)_live_/;
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);

/**
 * @param {Readonly<Record<string, string | undefined>>} env
 * @returns {string}
 */
export function assertSafeKey(env) {
  const { STRIPE_SECRET_KEY: key } = env;
  if (key === undefined || key === '') {
    throw new Refused('STRIPE_SECRET_KEY is not set');
  }
  if (LIVE_KEY.test(key)) {
    throw new Refused(
      'STRIPE_SECRET_KEY is a live key; the run takes only a test key',
    );
  }
  if (!TEST_KEY.test(key)) {
    throw new Refused(
      'STRIPE_SECRET_KEY is not a test key (sk_test_ or rk_test_)',
    );
  }
  return key;
}

/**
 * @param {string} site
 * @param {string} sandboxUrl
 * @returns {string} the origin to drive
 */
export function assertSafeSite(site, sandboxUrl) {
  let url;
  try {
    url = new URL(site);
  } catch {
    throw new Refused('--site is not a web address');
  }
  if (url.username !== '' || url.password !== '') {
    throw new Refused('--site must not carry a user name or password');
  }
  const sandbox = new URL(sandboxUrl);
  const sandboxHost =
    url.protocol === 'https:' &&
    url.hostname === sandbox.hostname &&
    url.port === '';
  const local = url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname);
  if (!sandboxHost && !local) {
    throw new Refused(
      `--site must be ${sandbox.origin} or a localhost preview; got host ${url.hostname}`,
    );
  }
  return url.origin;
}

/**
 * @param {string} text
 * @param {readonly string[]} secrets
 * @returns {string}
 */
export function redact(text, secrets) {
  let out = text.replace(
    /\b(?:sk|rk|pk)_(?:test|live)_[A-Za-z0-9_*]*/g,
    '[key]',
  );
  const sorted = [...secrets]
    .filter((secret) => secret !== '')
    .sort((a, b) => b.length - a.length);
  for (const secret of sorted) out = out.replaceAll(secret, '[hidden]');
  return out;
}

/**
 * @param {Readonly<Record<string, string | undefined>>} env
 */
export function assertNotProduction(env) {
  if (env.APP_ENV === 'production') {
    throw new Refused(
      'APP_ENV is production; the run drives the sandbox and never production',
    );
  }
}

/**
 * @param {string} actual the account the key belongs to
 * @param {string} pinned the sandbox account the project is pinned to
 */
export function assertPinnedAccount(actual, pinned) {
  if (actual !== pinned) {
    throw new Refused(
      `the Stripe key belongs to account ${actual}, not the sandbox account ${pinned}; nothing was written`,
    );
  }
}

/**
 * Reads the account the key belongs to. A restricted key without the read
 * permission is refused, naming the permission.
 * @param {{ accounts: { retrieveCurrent(): Promise<{ id: string }> } }} stripe
 * @param {(text: string) => string} redactText
 * @returns {Promise<string>}
 */
export async function readAccountId(stripe, redactText) {
  try {
    return (await stripe.accounts.retrieveCurrent()).id;
  } catch (error) {
    const said = error instanceof Error ? error.message : String(error);
    const denied =
      typeof error === 'object' &&
      error !== null &&
      'type' in error &&
      error.type === 'StripePermissionError';
    throw new Refused(
      denied
        ? `the Stripe key cannot read its own account; give the restricted key the Account read permission (GET /v1/account) so the run can check the account before it writes. Stripe said: ${redactText(said)}`
        : `could not read the Stripe account the key belongs to: ${redactText(said)}`,
    );
  }
}
