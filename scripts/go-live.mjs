// Puts the real site up: the production Worker on its own addresses, built with
// the live Stripe key. It runs only in the gated `Go live` job (see
// docs/handover/go-live.md), because a live key never reaches a laptop.
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Stripe from 'stripe';
import { createServer, loadEnv } from 'vite';
import {
  choicesFrom,
  judgeRealSite,
  liveKeyFrom,
  missingSecrets,
  refuseManyWorkshops,
  scrubLive,
} from './lib/go-live.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = loadEnv('production', root, '');

const PROBE_MS = 10_000;
// A new address needs its certificate before it answers.
const PROBE_WAITS_MS = [15_000, 30_000, 60_000, 60_000, 120_000];

/** @type {string[]} */
let hidden = [];
/** @param {string} text */
const scrub = (text) => scrubLive(text, hidden);
/** @param {string} text */
const say = (text) => {
  if (text.trim() !== '') console.log(scrub(text.trimEnd()));
};

/** @param {string} command @param {string[]} args @param {NodeJS.ProcessEnv} childEnv */
function run(command, args, childEnv) {
  const result = spawnSync(command, args, {
    cwd: root,
    encoding: 'utf8',
    env: childEnv,
    maxBuffer: 64 * 1024 * 1024,
  });
  say(result.stdout);
  say(result.stderr);
  return result;
}

/**
 * The endpoint step talks only to Stripe, so it gets no Cloudflare token.
 * @param {NodeJS.ProcessEnv} childEnv
 */
function withoutCloudflare(childEnv) {
  return Object.fromEntries(
    Object.entries(childEnv).filter(
      ([name]) => name !== 'CLOUDFLARE_API_TOKEN',
    ),
  );
}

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

async function loadSource() {
  const server = await createServer({
    root,
    appType: 'custom',
    server: { middlewareMode: true },
    logLevel: 'error',
    optimizeDeps: { noDiscovery: true },
  });
  try {
    /** @type {typeof import('../src/env/guard')} */
    const guard = await server.ssrLoadModule('/src/env/guard.ts');
    /** @type {typeof import('../src/record/status')} */
    const status = await server.ssrLoadModule('/src/record/status.ts');
    /** @type {typeof import('../src/stripe/file-store')} */
    const files = await server.ssrLoadModule('/src/stripe/file-store.ts');
    return {
      liveAccount: guard.PINNED_ACCOUNTS.production,
      parseStatus: status.parseStatus,
      signingSecretOf: files.signingSecretOf,
    };
  } finally {
    await server.close();
  }
}

/** @type {(text: string) => { url: string }} */
const parseSite = JSON.parse;

async function main() {
  const key = liveKeyFrom(env);
  hidden = [key];
  const { salesOpen, endpoint } = choicesFrom(env);
  refuseManyWorkshops(readdirSync(path.join(root, 'src/content/workshops')));
  const site = parseSite(
    readFileSync(path.join(root, 'src/content/site.json'), 'utf8'),
  );
  const { liveAccount, parseStatus, signingSecretOf } = await loadSource();

  const account = await new Stripe(key).accounts.retrieve(null);
  if (account.id !== liveAccount) {
    throw new Error(
      'the key belongs to another Stripe account than the one pinned in src/env/guard.ts; refusing to deploy',
    );
  }
  say(
    `go-live  account=${account.id}  sales=${salesOpen ? 'open' : 'closed'}  endpoint=${endpoint}`,
  );

  const scratch = mkdtempSync(
    path.join(env.RUNNER_TEMP ?? tmpdir(), 'go-live-'),
  );
  try {
    const buildEnv = {
      ...env,
      APP_ENV: 'production',
      OFFLINE: 'false',
      STRIPE_SECRET_KEY: key,
      STRIPE_ACCOUNT_ID: account.id,
      SALES_OPEN: String(salesOpen),
    };

    /** @type {Record<string, string>} */
    const secrets = {
      STRIPE_SECRET_KEY: key,
      APP_ENV: 'production',
      STRIPE_ACCOUNT_ID: account.id,
    };
    if (endpoint !== 'keep') {
      const storeFile = path.join(scratch, 'endpoint');
      const made = run(
        'node',
        [
          'scripts/stripe-endpoint.mjs',
          '--live',
          '--apply',
          ...(endpoint === 'recreate' ? ['--recreate'] : []),
        ],
        {
          ...withoutCloudflare(buildEnv),
          STRIPE_ENDPOINT_STORE_FILE: storeFile,
        },
      );
      if (made.status !== 0) {
        throw new Error(
          'the webhook endpoint step failed, and nothing was deployed. Read the lines above; when Stripe already holds the endpoint, run the job again with endpoint set to recreate.',
        );
      }
      const signing = existsSync(storeFile)
        ? signingSecretOf(readFileSync(storeFile, 'utf8'))
        : undefined;
      if (signing === undefined) {
        throw new Error(
          'the webhook endpoint step saved no signing secret, and nothing was deployed. Stripe shows a signing secret only when it creates an endpoint: run the job again with endpoint set to recreate.',
        );
      }
      hidden = [key, signing];
      secrets.STRIPE_WEBHOOK_SECRET = signing;
    }

    const secretsFile = path.join(scratch, 'secrets.json');
    writeFileSync(secretsFile, JSON.stringify(secrets), { mode: 0o600 });
    chmodSync(secretsFile, 0o600);

    const deployed = run(
      'npx',
      ['cf', 'deploy', '--secrets-file', secretsFile],
      buildEnv,
    );
    if (deployed.status !== 0) {
      throw new Error(
        endpoint === 'keep'
          ? 'the deploy failed; read the lines above'
          : endpoint === 'recreate'
            ? 'the deploy failed after the webhook endpoint was replaced. Stripe now signs with a secret the Worker may not hold, so live webhooks can fail until a run succeeds; the scheduled check still records bookings. Run the job again with endpoint set to recreate.'
            : 'the deploy failed after the webhook endpoint was made, and its signing secret may not have reached the Worker. Run the job again with endpoint set to recreate.',
      );
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }

  const listed = run(
    'npx',
    ['cf', 'workers', 'secrets', 'list', '--worker', 'workshop-frontend'],
    env,
  );
  if (listed.status !== 0) {
    throw new Error('could not list the secret names on the Worker');
  }
  const missing = missingSecrets(listed.stdout);
  if (missing.length > 0) {
    throw new Error(
      `the Worker is up without these secrets: ${missing.join(', ')}. Set them, then run the job again.`,
    );
  }
  say('the Worker holds all of its secrets');

  const url = `${new URL(site.url).origin}/api/record/status`;
  let verdict = judgeRealSite(await askStatus(url), parseStatus, url);
  for (const wait of PROBE_WAITS_MS) {
    if (verdict.healthy) break;
    await new Promise((resolve) => setTimeout(resolve, wait));
    verdict = judgeRealSite(await askStatus(url), parseStatus, url);
  }
  say(verdict.say);
  if (!verdict.healthy) process.exitCode = 1;
}

try {
  await main();
} catch (error) {
  console.error(
    `go-live failed: ${scrub(error instanceof Error ? error.message : String(error))}`,
  );
  process.exitCode = 1;
}
