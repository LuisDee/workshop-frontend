import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import Stripe from 'stripe';
import { createServer, loadEnv } from 'vite';
import {
  SANDBOX_HAS_NO_CLOCK,
  deployFailedAfterSync,
} from './lib/preview-deploy-notes.mjs';
import { passEntryFrom } from './lib/pass-entry.mjs';
import { judgeStatusAnswer, previewUrlFrom } from './lib/preview-health.mjs';
import {
  hideValues,
  loadSettings,
  passFailureNotFound,
  settingsEntriesFrom,
  valuesToHide,
  webhookSecretFrom,
  secretsFileText,
} from './lib/preview-settings.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const loadedEnv = loadEnv('production', root, '');
const SECRET_ENTRY = passEntryFrom(loadedEnv);
const KEY_SHAPE = /\b(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]+/g;

/** @type {string[]} */
let settingValues = [];

/** @param {string} text */
const scrub = (text) =>
  hideValues(text, settingValues).replace(
    KEY_SHAPE,
    (key) => `${key.slice(0, 8)}...`,
  );

/** @param {string} entry @returns {string | null} */
function readPass(entry) {
  try {
    return execFileSync('pass', ['show', entry], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  } catch (error) {
    const stderr =
      error !== null && typeof error === 'object' && 'stderr' in error
        ? String(error.stderr)
        : '';
    return passFailureNotFound(entry, stderr);
  }
}

/** @param {string} entry */
function fromPass(entry) {
  const text = readPass(entry);
  if (text === null) throw new Error(`pass has no readable entry ${entry}`);
  return text;
}

async function webhookEntryName() {
  const server = await createServer({
    root,
    appType: 'custom',
    server: { middlewareMode: true },
    logLevel: 'error',
    optimizeDeps: { noDiscovery: true },
  });
  try {
    /** @type {typeof import('../src/stripe/pass-store')} */
    const store = await server.ssrLoadModule('/src/stripe/pass-store.ts');
    return store.SANDBOX_SECRET_ENTRY;
  } finally {
    await server.close();
  }
}

/** @param {string} key @param {string} prefix @param {string} label */
function requireTestKey(key, prefix, label) {
  if (!key.startsWith(prefix)) {
    throw new Error(
      `${label} is not a ${prefix} sandbox key; refusing to deploy`,
    );
  }
}

/** @param {string[]} argv */
function previewName(argv) {
  const at = argv.indexOf('--preview-name');
  return at === -1 ? 'sandbox' : (argv[at + 1] ?? 'sandbox');
}

const PROBE_MS = 10_000;
const PROBE_WAITS_MS = [10_000, 30_000];

/** @param {string} url */
async function askStatus(url) {
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(PROBE_MS),
    });
    return { status: response.status, body: await response.text() };
  } catch {
    return { status: null, body: null };
  }
}

const NO_PREVIEW_ADDRESS =
  'cf did not print a preview address, so the status route was not checked. Open the preview address by hand and check /api/record/status.';

/** @param {string} deployOutput */
async function probeDeployedStatus(deployOutput) {
  const url = previewUrlFrom(deployOutput);
  if (url === null) return { healthy: false, say: NO_PREVIEW_ADDRESS };
  const server = await createServer({
    root,
    appType: 'custom',
    server: { middlewareMode: true },
    logLevel: 'error',
    optimizeDeps: { noDiscovery: true },
  });
  try {
    /** @type {typeof import('../src/record/status')} */
    const { parseStatus } = await server.ssrLoadModule('/src/record/status.ts');
    let verdict = judgeStatusAnswer(await askStatus(url), parseStatus);
    for (const wait of PROBE_WAITS_MS) {
      if (verdict.healthy) break;
      await new Promise((resolve) => setTimeout(resolve, wait));
      verdict = judgeStatusAnswer(await askStatus(url), parseStatus);
    }
    return verdict;
  } finally {
    await server.close();
  }
}

const scratch = mkdtempSync(path.join(tmpdir(), 'preview-deploy-'));
let status = 1;
let syncOutput = null;
let deployOutput = '';
try {
  const secret = fromPass(SECRET_ENTRY);
  requireTestKey(secret, 'rk_test_', SECRET_ENTRY);
  const say = (/** @type {string} */ line) => process.stdout.write(`${line}\n`);
  const settings = {
    ...loadSettings(settingsEntriesFrom(loadedEnv), readPass, say),
    ...webhookSecretFrom(await webhookEntryName(), readPass, say),
  };
  settingValues = valuesToHide(settings);
  const account = await new Stripe(secret).accounts.retrieve(null);

  const buildEnv = {
    ...loadedEnv,
    APP_ENV: 'preview',
    OFFLINE: 'false',
    STRIPE_SECRET_KEY: secret,
    STRIPE_ACCOUNT_ID: account.id,
  };

  const synced = spawnSync('node', ['scripts/stripe-sync.mjs', '--apply'], {
    cwd: root,
    encoding: 'utf8',
    env: buildEnv,
  });
  process.stdout.write(scrub(synced.stdout));
  process.stderr.write(scrub(synced.stderr));
  if (synced.status !== 0) {
    throw new Error('stripe sync failed; nothing was deployed');
  }
  syncOutput = synced.stdout;

  const secretsFile = path.join(scratch, 'secrets.json');
  writeFileSync(
    secretsFile,
    secretsFileText(settings, {
      STRIPE_SECRET_KEY: secret,
      STRIPE_ACCOUNT_ID: account.id,
      APP_ENV: 'preview',
    }),
    { mode: 0o600 },
  );
  chmodSync(secretsFile, 0o600);

  const result = spawnSync(
    'npx',
    [
      'cf',
      'previews',
      'deploy',
      '--secrets-file',
      secretsFile,
      '--preview-name',
      previewName(process.argv.slice(2)),
    ],
    {
      cwd: root,
      encoding: 'utf8',
      env: buildEnv,
    },
  );
  process.stdout.write(scrub(result.stdout));
  process.stderr.write(scrub(result.stderr));
  deployOutput = result.stdout;
  status = result.status ?? 1;
} catch (error) {
  process.stderr.write(
    `preview-deploy failed: ${scrub(error instanceof Error ? error.message : String(error))}\n`,
  );
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
if (status !== 0 && syncOutput !== null) {
  process.stderr.write(
    `\n${deployFailedAfterSync(syncOutput, `npm run preview:deploy -- --preview-name ${previewName(process.argv)}`)}\n`,
  );
}
if (status === 0) {
  const verdict = await probeDeployedStatus(deployOutput);
  process.stdout.write(`\n${scrub(verdict.say)}\n`);
  if (!verdict.healthy) {
    process.stderr.write(
      'The deploy exited 0 but the preview is not healthy.\n',
    );
    status = 1;
  }
  process.stdout.write(`\n${SANDBOX_HAS_NO_CLOCK}\n`);
}
process.exitCode = status;
