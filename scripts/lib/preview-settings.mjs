export const DEFAULT_ENTRY_MISSING =
  'door list not configured on this preview: no pass entry for its settings, so /admin/door-list answers 404';

export const EMAIL_ENTRY_MISSING =
  'email not configured on this preview: no pass entry for its settings, so confirmation email stays off';

/** The default pass entries, each with the notice printed when it is absent. */
const DEFAULT_ENTRIES = [
  {
    entry: 'cloudflare/workshop/door-list-access',
    missing: DEFAULT_ENTRY_MISSING,
  },
  {
    entry: 'resend/workshop/sandbox-email-settings',
    missing: EMAIL_ENTRY_MISSING,
  },
];

export const DEFAULT_SETTINGS_ENTRIES = DEFAULT_ENTRIES.map(
  ({ entry }) => entry,
);

export const SETTING_NAMES = [
  'STRIPE_WEBHOOK_SECRET',
  'ACCESS_TEAM_DOMAIN',
  'ACCESS_AUDIENCE',
  'ACCESS_ALLOWED_EMAILS',
  'EMAIL_MODE',
  'EMAIL_FROM',
  'RESEND_API_KEY',
  'ORGANISER_EMAILS',
];

export const WEBHOOK_ENTRY_MISSING =
  'webhook secret not configured on this preview: no pass entry for it, so test purchases will not reach the payment record';

/** @param {Record<string, string | undefined>} env */
export function settingsEntriesFrom(env) {
  const chosen = env.PREVIEW_SETTINGS_ENTRIES;
  if (chosen === undefined || chosen.trim() === '') {
    return { entries: DEFAULT_SETTINGS_ENTRIES, named: false };
  }
  const entries = chosen
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry !== '');
  return { entries, named: true };
}

/**
 * @param {string} entry @param {string} text
 * @returns {Record<string, string>}
 */
export function parseSettings(entry, text) {
  /** @type {unknown} */
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`pass entry ${entry} is not a JSON object of strings`);
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`pass entry ${entry} is not a JSON object of strings`);
  }
  /** @type {Record<string, string>} */
  const settings = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (!SETTING_NAMES.includes(key)) {
      throw new Error(
        `pass entry ${entry} holds the key ${key}, which a preview may not take from settings`,
      );
    }
    if (typeof value !== 'string') {
      throw new Error(`pass entry ${entry} key ${key} is not a string`);
    }
    settings[key] = value;
  }
  return settings;
}

/**
 * @param {{ entries: string[]; named: boolean }} chosen
 * @param {(entry: string) => string | null} read
 * @param {(line: string) => void} notice
 */
export function loadSettings(chosen, read, notice) {
  /** @type {Record<string, string>} */
  const settings = {};
  for (const entry of chosen.entries) {
    const text = read(entry);
    if (text === null) {
      if (chosen.named) {
        throw new Error(`pass has no readable entry ${entry}`);
      }
      notice(
        DEFAULT_ENTRIES.find((candidate) => candidate.entry === entry)
          ?.missing ?? `pass has no readable entry ${entry}`,
      );
      continue;
    }
    Object.assign(settings, parseSettings(entry, text));
  }
  return settings;
}

/**
 * cf keeps a secret the preview had last time and the new file omits, so a
 * missing email entry writes EMAIL_MODE off explicitly.
 * @param {Record<string, string>} settings @param {Record<string, string>} fixed
 */
export const secretsFileText = (settings, fixed) =>
  JSON.stringify({ EMAIL_MODE: 'off', ...settings, ...fixed });

/** @param {string} text @param {string[]} values */
export function hideValues(text, values) {
  let hidden = text;
  const longestFirst = [...values].sort((a, b) => b.length - a.length);
  for (const value of longestFirst) {
    if (value !== '') hidden = hidden.split(value).join('[hidden]');
  }
  return hidden;
}

/** @param {Record<string, string>} settings */
export const valuesToHide = (settings) =>
  Object.values(settings).flatMap((value) => [
    value,
    ...value.split(',').map((piece) => piece.trim()),
  ]);

/**
 * The signing secret is one raw line, as `stripe:endpoint` stores it.
 * @param {string} entry
 * @param {(entry: string) => string | null} read
 * @param {(line: string) => void} notice
 * @returns {Record<string, string>}
 */
export function webhookSecretFrom(entry, read, notice) {
  const text = read(entry);
  if (text === null) {
    notice(WEBHOOK_ENTRY_MISSING);
    return {};
  }
  const secret = text.split(/\r?\n/)[0]?.trim() ?? '';
  if (secret === '') throw new Error(`pass entry ${entry} is empty`);
  if (!secret.startsWith('whsec_')) {
    throw new Error(
      `pass entry ${entry} does not hold a webhook signing secret`,
    );
  }
  return { STRIPE_WEBHOOK_SECRET: secret };
}

/**
 * @param {string} entry @param {string} stderr
 * @returns {null}
 */
export function passFailureNotFound(entry, stderr) {
  if (stderr.trim() === `Error: ${entry} is not in the password store.`) {
    return null;
  }
  throw new Error(`pass could not read entry ${entry}`);
}
