import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import Stripe from 'stripe';
import { loadEnv } from 'vite';
import {
  SANDBOX_HAS_NO_CLOCK,
  deployFailedAfterSync,
} from './lib/preview-deploy-notes.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SECRET_ENTRY = 'stripe/workshop/sandbox-restricted';
const KEY_SHAPE = /\b(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]+/g;

/** @param {string} text */
const scrub = (text) =>
  text.replace(KEY_SHAPE, (key) => `${key.slice(0, 8)}...`);

/** @param {string} entry */
function fromPass(entry) {
  try {
    return execFileSync('pass', ['show', entry], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  } catch {
    throw new Error(`pass has no readable entry ${entry}`);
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

const scratch = mkdtempSync(path.join(tmpdir(), 'preview-deploy-'));
let status = 1;
let syncOutput = null;
try {
  const secret = fromPass(SECRET_ENTRY);
  requireTestKey(secret, 'rk_test_', SECRET_ENTRY);
  const account = await new Stripe(secret).accounts.retrieve(null);

  const buildEnv = {
    ...loadEnv('production', root, ''),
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
    JSON.stringify({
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
if (status === 0) process.stdout.write(`\n${SANDBOX_HAS_NO_CLOCK}\n`);
process.exitCode = status;
