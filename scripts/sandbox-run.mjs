import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { chromium, devices, webkit } from 'playwright';
import Stripe from 'stripe';
import { createServer, loadEnv } from 'vite';
import site from '../src/content/site.json' with { type: 'json' };
import { main } from './lib/sandbox-run/cli.mjs';
import { PLAN, runPlan } from './lib/sandbox-run/plan.mjs';
import { readAccountId, redact as mask } from './lib/sandbox-run/safety.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
/** @type {import('vite').ViteDevServer | undefined} */
let server;

async function startServer() {
  server ??= await createServer({
    root,
    appType: 'custom',
    server: { middlewareMode: true },
    logLevel: 'error',
    optimizeDeps: { noDiscovery: true },
  });
  return server;
}

async function loadLib() {
  const vite = await startServer();
  /** @type {typeof import('../src/record/derive')} */
  const derive = await vite.ssrLoadModule('/src/record/derive.ts');
  /** @type {typeof import('../src/record/d1-ledger')} */
  const ledger = await vite.ssrLoadModule('/src/record/d1-ledger.ts');
  /** @type {typeof import('../src/admin/door-list')} */
  const door = await vite.ssrLoadModule('/src/admin/door-list.ts');
  /** @type {typeof import('../src/lib/sale-state')} */
  const sale = await vite.ssrLoadModule('/src/lib/sale-state.ts');
  /** @type {typeof import('../src/lib/price')} */
  const price = await vite.ssrLoadModule('/src/lib/price.ts');
  /** @type {typeof import('../src/lib/workshop-when')} */
  const when = await vite.ssrLoadModule('/src/lib/workshop-when.ts');
  /** @type {typeof import('../src/stripe/desired')} */
  const desired = await vite.ssrLoadModule('/src/stripe/desired.ts');
  /** @type {typeof import('../src/record/reader')} */
  const reader = await vite.ssrLoadModule('/src/record/reader.ts');
  /** @type {typeof import('../src/lib/workshop-files')} */
  const files = await vite.ssrLoadModule('/src/lib/workshop-files.ts');
  /** @type {typeof import('../src/email/render')} */
  const email = await vite.ssrLoadModule('/src/email/render.ts');
  const [workshop] = files.loadWorkshops(
    path.join(root, 'src/content/workshops'),
  );
  if (workshop === undefined) throw new Error('no workshop file');
  return {
    workshop,
    createRestReader: reader.createRestReader,
    lib: {
      ledgerView: derive.ledgerView,
      placesTaken: derive.placesTaken,
      bookingNumber: derive.bookingNumber,
      isTestBooking: derive.isTestBooking,
      parseStoredRows: ledger.parseStoredRows,
      buildDoorList: door.buildDoorList,
      saleStateOf: sale.saleStateOf,
      priceAt: price.priceAt,
      formatPrice: price.formatPrice,
      workshopWhen: when.workshopWhen,
      testCouponId: desired.testCouponId,
      confirmationSubject: email.confirmationSubject,
    },
  };
}

/** @type {import('./lib/sandbox-run/cli.mjs').Deps['account']} */
async function account(env) {
  /** @type {typeof import('../src/env/guard')} */
  const guard = await (await startServer()).ssrLoadModule('/src/env/guard.ts');
  const key = env.STRIPE_SECRET_KEY ?? '';
  const actual = await readAccountId(new Stripe(key), (text) =>
    mask(text, [key]),
  );
  return { actual, pinned: guard.SANDBOX_ACCOUNT_ID };
}

/** @type {import('./lib/sandbox-run/cli.mjs').Deps['run']} */
async function run({ site: origin, out, env }) {
  const { workshop, lib, createRestReader } = await loadLib();
  mkdirSync(path.join(out, 'shots'), { recursive: true });
  mkdirSync(path.join(out, 'emails'), { recursive: true });
  const secrets = new Set(
    [
      'STRIPE_SECRET_KEY',
      'RESEND_API_KEY',
      'CLOUDFLARE_API_TOKEN',
      'CLOUDFLARE_ACCOUNT_ID',
      'ATTENDEES_DATABASE_ID',
    ]
      .map((name) => env[name])
      .filter((value) => value !== undefined && value !== ''),
  );
  const redact = (/** @type {string} */ text) => mask(text, [...secrets]);
  /** @type {{ chromium?: import('playwright').Browser; webkit?: import('playwright').Browser }} */
  const browsers = {};
  /** @type {import('stripe').default | undefined} */
  let stripe;
  /** @type {import('./lib/sandbox-run/steps.mjs').Ctx} */
  const ctx = {
    site: origin,
    runId: Math.random().toString(36).slice(2, 8),
    has: (name) => (env[name] ?? '') !== '',
    get: (name) => env[name] ?? '',
    redact,
    hide: (secret) => secrets.add(secret),
    workshop,
    lib,
    now: () => new Date(),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    fetch,
    launch: async (kind, phone) => {
      const browser = browsers[kind];
      if (browser === undefined) throw new Error(`${kind} is not launched`);
      const context = await browser.newContext(
        phone
          ? devices['iPhone 17']
          : { viewport: { width: 1440, height: 900 } },
      );
      return context;
    },
    stripe: () => {
      stripe ??= new Stripe(env.STRIPE_SECRET_KEY ?? '');
      return stripe;
    },
    reader: createRestReader({
      accountId: env.CLOUDFLARE_ACCOUNT_ID ?? '',
      databaseId: env.ATTENDEES_DATABASE_ID ?? '',
      token: env.CLOUDFLARE_API_TOKEN ?? '',
      fetch,
    }),
    outbox: (sessionId) =>
      createRestReader({
        accountId: env.CLOUDFLARE_ACCOUNT_ID ?? '',
        databaseId: env.ATTENDEES_DATABASE_ID ?? '',
        token: env.CLOUDFLARE_API_TOKEN ?? '',
        fetch,
        sql: `SELECT o.kind AS kind, l.event AS event, l.seq AS seq FROM email_outbox o LEFT JOIN email_log l ON l.session_id = o.session_id AND l.kind = o.kind WHERE o.session_id = '${sessionId.replaceAll("'", "''")}' ORDER BY l.seq`,
      }).selectRows(),
    shot: async (page, name, options = {}) => {
      const file = `shots/${name}.png`;
      await page.screenshot({
        path: path.join(out, file),
        fullPage: name.startsWith('home'),
        ...(options.mask === undefined ? {} : { mask: options.mask }),
      });
      return file;
    },
    save: (file, text) => {
      writeFileSync(path.join(out, file), redact(text));
      return file;
    },
    state: {},
  };
  try {
    browsers.chromium = await chromium.launch();
    browsers.webkit = await webkit.launch();
    const rows = await runPlan(PLAN, ctx);
    return { rows, redact };
  } finally {
    await browsers.chromium?.close();
    await browsers.webkit?.close();
    await server?.close();
  }
}

const code = await main({
  argv,
  env: loadEnv('development', root, ''),
  sandboxUrl: site.sandboxUrl,
  plan: PLAN,
  out: (text) => {
    console.log(text);
  },
  err: (text) => {
    console.error(text);
  },
  write: (file, text) => {
    const dir = path.resolve(argv[argv.indexOf('--out') + 1] ?? '.');
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, file), text);
  },
  now: () => new Date(),
  account,
  run,
});
await server?.close();
process.exitCode = code;
