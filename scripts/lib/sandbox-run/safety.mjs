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
 * Refuses a missing key, a live key and anything that is not a test key.
 * The message never holds the key.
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
 * Accepts the sandbox workers.dev host over https, or a localhost preview.
 * Nothing else: no other host, no userinfo, no other port on the sandbox host.
 * @param {string} site
 * @param {string} sandboxUrl the `sandboxUrl` of src/content/site.json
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
 * Masks every secret value in a text. Longer secrets go first.
 * @param {string} text
 * @param {readonly string[]} secrets
 * @returns {string}
 */
export function redact(text, secrets) {
  let out = text.replace(
    /\b(?:sk|rk|pk)_(?:test|live)_[A-Za-z0-9_*]*/g,
    '[key]',
  );
  out = out.replace(/\bre_[A-Za-z0-9_]{8,}/g, '[key]');
  const sorted = [...secrets]
    .filter((secret) => secret !== '')
    .sort((a, b) => b.length - a.length);
  for (const secret of sorted) out = out.replaceAll(secret, '[hidden]');
  return out;
}
