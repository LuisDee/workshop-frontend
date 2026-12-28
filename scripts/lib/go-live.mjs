import { hideValues } from './preview-settings.mjs';

/** Every secret the Worker declares. `tests/unit/go-live.test.ts` holds this to cloudflare.config.ts. */
export const WORKER_SECRETS = [
  'STRIPE_SECRET_KEY',
  'STRIPE_WEBHOOK_SECRET',
  'ACCESS_TEAM_DOMAIN',
  'ACCESS_AUDIENCE',
  'ACCESS_ALLOWED_EMAILS',
  'EMAIL_MODE',
  'EMAIL_FROM',
  'RESEND_API_KEY',
  'ORGANISER_EMAILS',
  'APP_ENV',
  'STRIPE_ACCOUNT_ID',
];

const SALES = new Map([
  ['open', true],
  ['closed', false],
]);
const ENDPOINTS = ['keep', 'create', 'recreate'];

/**
 * What the owner chose when starting the job.
 * @param {Readonly<Record<string, string | undefined>>} env
 * @returns {{ salesOpen: boolean, endpoint: 'keep' | 'create' | 'recreate' }}
 */
export function choicesFrom(env) {
  const salesOpen = SALES.get(env.GO_LIVE_SALES ?? '');
  if (salesOpen === undefined) {
    throw new Error('GO_LIVE_SALES must be open or closed');
  }
  const endpoint = env.GO_LIVE_ENDPOINT ?? '';
  if (!ENDPOINTS.includes(endpoint)) {
    throw new Error('GO_LIVE_ENDPOINT must be keep, create or recreate');
  }
  return {
    salesOpen,
    endpoint: /** @type {'keep' | 'create' | 'recreate'} */ (endpoint),
  };
}

/**
 * The job is the only place a live key may be. A laptop is refused.
 * @param {Readonly<Record<string, string | undefined>>} env
 * @returns {string} the restricted live key
 */
export function liveKeyFrom(env) {
  if (env.GITHUB_ACTIONS !== 'true') {
    throw new Error(
      'go-live runs only in the gated GitHub job; a live key never reaches a laptop',
    );
  }
  const key = env.STRIPE_SECRET_KEY ?? '';
  if (!key.startsWith('rk_live_')) {
    throw new Error(
      'STRIPE_SECRET_KEY is not a restricted live key (rk_live_); refusing to deploy',
    );
  }
  return key;
}

/**
 * The confirmation emails, the payment reconciliation and the door list each
 * serve one workshop and stop when they find another number of them. The page
 * would still sell, so the deploy is refused instead.
 * @param {readonly string[]} names the files in src/content/workshops
 */
export function refuseManyWorkshops(names) {
  const workshops = names.filter((name) => name.endsWith('.json'));
  if (workshops.length !== 1) {
    throw new Error(
      `the site can run one workshop at a time and src/content/workshops holds ${String(workshops.length)}. With any other number the confirmation emails, the payment check and the door list stop. Nothing was deployed.`,
    );
  }
}

const KEY_SHAPE = /\b(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]+/g;
const SIGNING_SHAPE = /\bwhsec_[A-Za-z0-9]+/g;

/**
 * Text that is safe to print: no key, no signing secret, none of the given values.
 * @param {string} text @param {readonly string[]} values
 */
export function scrubLive(text, values) {
  return hideValues(text, values)
    .replace(KEY_SHAPE, (key) => `${key.slice(0, 8)}...`)
    .replace(SIGNING_SHAPE, 'whsec_...');
}

/**
 * The declared secrets that the Worker does not hold, from the text of
 * `cf workers secrets list`, which prints names and never values.
 * @param {string} listed
 * @returns {string[]}
 */
export function missingSecrets(listed) {
  const held = new Set(
    [...listed.matchAll(/"name"\s*:\s*"([^"]+)"/g)].map((match) => match[1]),
  );
  return WORKER_SECRETS.filter((name) => !held.has(name));
}

/**
 * @param {{ status: number | null, body: string | null }} answer
 * @param {(text: string) => { state: string } | undefined} parse
 * @param {string} url
 * @returns {{ healthy: boolean, say: string }}
 */
export function judgeRealSite({ status, body }, parse, url) {
  if (status === null) {
    return {
      healthy: false,
      say: `The real site did not answer at ${url}. A new address can take a few minutes; open it in a browser, then run the job again if it stays down.`,
    };
  }
  const parsed = status === 200 ? parse(body ?? '') : undefined;
  if (parsed !== undefined) {
    return {
      healthy: true,
      say: `The real site can read its payment database (record state: ${parsed.state}).`,
    };
  }
  return {
    healthy: false,
    say: `The real site answered ${url} with status ${String(status)} and no record state. Check the D1 binding and that the migrations are applied to the real database.`,
  };
}
