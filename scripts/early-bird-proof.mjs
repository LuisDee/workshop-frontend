import { spawn } from 'node:child_process';
import { createServer as createHttp } from 'node:http';
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import Stripe from 'stripe';
import { createServer, loadEnv } from 'vite';

/**
 * Sandbox proof for task 6.15: two payment links, one shared pool, a cut-off.
 * Every Stripe object is made by `scripts/stripe-sync.mjs` from throwaway
 * workshop files. The only direct writes are the one limit experiment and the
 * final archive sweep, both listed in the evidence README.
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = loadEnv('development', root, '');
const secret = env.STRIPE_SECRET_KEY;
const THANKS_PORT = 47388;
const APP = `http://localhost:${String(THANKS_PORT)}`;
const WAIT = 30_000;
const out = path.join(root, 'docs/evidence/6.15');
const DEADLINE_MINUTES = Number(env.DEADLINE_MINUTES ?? 9);

/** @param {number} ms */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** @param {unknown} e */
const message = (e) =>
  (e instanceof Error ? e.message : String(e)).split('\n')[0]?.slice(0, 300) ??
  '';

mkdirSync(path.join(out, 'logs'), { recursive: true });
mkdirSync(path.join(out, 'screens'), { recursive: true });
const resultsFile = path.join(out, 'results.jsonl');
const logFile = path.join(out, 'logs/run.txt');
writeFileSync(resultsFile, '');
writeFileSync(logFile, '');

/** @param {string} text */
const clean = (text) => {
  const masked = text.replace(/\b[rs]k_(?:test|live)_[\w.*]*/g, '[key]');
  return secret === undefined || secret === ''
    ? masked
    : masked.replaceAll(secret, '[key]');
};
/** @param {string} line */
function log(line) {
  const text = clean(line);
  console.log(text);
  appendFileSync(logFile, `${text}\n`);
}

/**
 * @param {string} id
 * @param {'PASS' | 'FAIL' | 'CANNOT'} verdict
 * @param {string} detail
 * @param {Record<string, unknown>} [data]
 */
function record(id, verdict, detail, data = {}) {
  appendFileSync(
    resultsFile,
    `${clean(JSON.stringify({ id, verdict, detail, ...data }))}\n`,
  );
  log(`${verdict.padEnd(6)} ${id}: ${detail}`);
}

/** @param {number} epochMs */
function losAngeles(epochMs) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Los_Angeles',
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
      .formatToParts(new Date(epochMs))
      .map((p) => [p.type, p.value]),
  );
  const at = (/** @type {string} */ name) => parts[name] ?? '';
  return `${at('year')}-${at('month')}-${at('day')}T${at('hour')}:${at('minute')}:${at('second')}`;
}

const runId = Date.now().toString(36);
/** @type {Record<string, unknown>} */
// eslint-disable-next-line @typescript-eslint/no-unsafe-assignment -- our own committed workshop file
const template = JSON.parse(
  readFileSync(
    path.join(root, 'src/content/workshops/beginner-heels-workshop.json'),
    'utf8',
  ),
);

/**
 * @param {string} key
 * @param {{ capacity: number; deadlineEpochMs: number; dayOffset: number }} spec
 */
function shopFile(key, spec) {
  const day = new Date(Date.UTC(2027, 5, 1) + spec.dayOffset * 86_400_000)
    .toISOString()
    .slice(0, 10);
  return {
    ...template,
    slug: `eb615-${key}-${runId}`,
    start: { at: `${day}T12:00:00`, zone: 'America/Los_Angeles' },
    end: { at: `${day}T16:00:00`, zone: 'America/Los_Angeles' },
    capacity: spec.capacity,
    stripeLookupKey: `eb615-${key}-${runId}`,
    status: 'draft',
    waiverRequired: false,
    paymentMethods: ['card'],
    earlyBird: {
      price: 5000,
      deadline: {
        at: losAngeles(spec.deadlineEpochMs),
        zone: 'America/Los_Angeles',
      },
    },
  };
}

const server = await createServer({
  root,
  appType: 'custom',
  server: { middlewareMode: true },
  logLevel: 'error',
  optimizeDeps: { noDiscovery: true },
});

/** @type {Stripe | undefined} */
let stripeClient;
/** @type {Map<string, { dir: string; workshop: string; product: string }>} */
const shops = new Map();
let exitCode = 0;
/** @type {() => void} */
let closeThanks = () => undefined;
/** @type {import('playwright').Browser | undefined} */
let browserHandle;

try {
  /** @type {typeof import('../src/env/guard')} */
  const guard = await server.ssrLoadModule('/src/env/guard.ts');
  /** @type {typeof import('../src/env/parse')} */
  const parse = await server.ssrLoadModule('/src/env/parse.ts');
  /** @type {typeof import('../src/stripe/real')} */
  const real = await server.ssrLoadModule('/src/stripe/real.ts');
  /** @type {typeof import('../src/stripe/gateway')} */
  const gateway = await server.ssrLoadModule('/src/stripe/gateway.ts');
  /** @type {typeof import('../src/stripe/desired')} */
  const desired = await server.ssrLoadModule('/src/stripe/desired.ts');

  const config = parse.parseEnvironment(env);
  if (config.environment === 'production') {
    throw new Error('early-bird-proof never runs against production');
  }
  const verdict = guard.checkEnvironment({ ...config, offline: true });
  if (!verdict.ok) throw new Error(verdict.message);
  if (secret === undefined || secret === '') {
    throw new Error('STRIPE_SECRET_KEY is missing');
  }
  const reader = gateway.readOnly(real.createRealGateway(secret));
  const account = await reader.account();
  if (account.id !== guard.PINNED_ACCOUNTS[config.environment]) {
    throw new Error(`the key belongs to ${account.id}, not the pinned account`);
  }
  const stripe = new Stripe(secret, { apiVersion: real.API_VERSION });
  stripeClient = stripe;
  log(`account ${account.id}, run ${runId}, ${new Date().toISOString()}`);
  // The payment links redirect to APP/thanks/, so something must answer there.
  const thanks = createHttp((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<h1>Thank you</h1>');
  });
  await new Promise((resolve, reject) => {
    thanks.once('error', reject);
    thanks.listen(THANKS_PORT, '127.0.0.1', () => {
      resolve(undefined);
    });
  });
  closeThanks = () => {
    thanks.close();
  };

  /**
   * @param {string} key
   * @param {string[]} flags
   * @returns {Promise<{ code: number | null; output: string }>}
   */
  function sync(key, flags) {
    const shop = shops.get(key);
    if (shop === undefined) throw new Error(`no shop ${key}`);
    return new Promise((resolve) => {
      const child = spawn(
        process.execPath,
        [
          path.join(root, 'scripts/stripe-sync.mjs'),
          '--workshops-dir',
          shop.dir,
          '--site-url',
          APP,
          ...flags,
        ],
        { cwd: root, env },
      );
      let output = '';
      child.stdout.on('data', (d) => {
        output += String(d);
      });
      child.stderr.on('data', (d) => {
        output += String(d);
      });
      child.on('close', (code) => {
        resolve({ code, output: guard.scrubKeys(output, secret) });
      });
    });
  }

  /**
   * @param {string} key
   * @param {string[]} flags
   * @param {string} logName
   */
  async function syncLogged(key, flags, logName) {
    const result = await sync(key, flags);
    writeFileSync(
      path.join(out, 'logs', `${logName}.txt`),
      `${clean(result.output)}\nexit ${String(result.code)}\n`,
    );
    return result;
  }

  /**
   * @param {string} key
   * @param {{ capacity: number; deadlineEpochMs: number; dayOffset: number }} spec
   */
  function makeShop(key, spec) {
    const dir = mkdtempSync(path.join(os.tmpdir(), `eb615-${key}-`));
    const file = shopFile(key, spec);
    writeFileSync(path.join(dir, `${key}.json`), JSON.stringify(file, null, 2));
    shops.set(key, {
      dir,
      workshop: file.stripeLookupKey,
      product: `workshop-${file.slug}`,
    });
    return file;
  }

  /** @param {string} key */
  async function state(key) {
    const shop = shops.get(key);
    if (shop === undefined) throw new Error(`no shop ${key}`);
    const links = (await reader.listLinks()).filter(
      (l) => l.metadata.workshop === shop.workshop,
    );
    /** @param {'early' | 'standard'} tier */
    const pick = (tier) =>
      links
        .filter((l) => desired.tierOfLink(l) === tier)
        .sort((a, b) => b.created - a.created)
        .map((l) => ({
          id: l.id,
          active: l.active,
          limit: l.limit,
          count: l.count,
          url: l.url,
          message: l.inactiveMessage,
        }));
    const prices = await stripe.prices.list({
      product: shop.product,
      limit: 20,
    });
    return {
      early: pick('early'),
      standard: pick('standard'),
      prices: prices.data.map((p) => ({
        id: p.id,
        amount: p.unit_amount,
        active: p.active,
        lookup: p.lookup_key,
      })),
    };
  }

  const browser = await chromium.launch();
  browserHandle = browser;

  /**
   * Opens a link, pays with the visa test card, reads the finished session.
   * @param {string} url
   * @param {string} email
   * @param {string} shot
   */
  async function buy(url, email, shot) {
    const context = await browser.newContext({
      viewport: { width: 700, height: 600 },
    });
    try {
      const page = await context.newPage();
      await page.goto(url, { timeout: WAIT });
      await page.waitForSelector('input[name=cardNumber]', { timeout: WAIT });
      await page.waitForTimeout(1500);
      const body = (await page.locator('body').innerText()).replace(
        /\s+/g,
        ' ',
      );
      const total = /Total due[^$]*\$\s?[\d.,]+|\$\s?[\d.,]+\s*USD/i.exec(
        body,
      )?.[0];
      await page.fill('input[name=email]', email);
      await page.fill('input[name=cardNumber]', '4242424242424242');
      await page.fill('input[name=cardExpiry]', '12 / 34');
      await page.fill('input[name=cardCvc]', '123');
      await page.fill('input[name=billingName]', 'Test Buyer');
      const postcode = page.locator('input[name=billingPostalCode]');
      if ((await postcode.count()) > 0) await postcode.fill('90210');
      await page
        .locator('[data-testid="hosted-payment-submit-button"]')
        .click();
      await page.waitForURL(`${APP}/thanks/?session_id=*`, { timeout: WAIT });
      const id = new URL(page.url()).searchParams.get('session_id');
      await page.screenshot({
        path: path.join(out, 'screens', `${shot}.png`),
      });
      if (id === null) throw new Error('no session id in the thanks URL');
      const session = await stripe.checkout.sessions.retrieve(id);
      return {
        ok: true,
        session: session.id,
        status: session.status,
        paid: session.payment_status,
        amount: session.amount_total,
        shownTotal: total ?? 'not read',
      };
    } catch (error) {
      return { ok: false, error: message(error) };
    } finally {
      await context.close().catch(() => undefined);
    }
  }

  /**
   * Opens a link and reports what the page says, without paying.
   * @param {string} url
   * @param {string} shot
   */
  async function look(url, shot) {
    const context = await browser.newContext({
      viewport: { width: 700, height: 500 },
    });
    try {
      const page = await context.newPage();
      const response = await page.goto(url, { timeout: WAIT });
      await page.waitForTimeout(2500);
      const text = (
        await page
          .locator('body')
          .innerText()
          .catch(() => '')
      )
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 300);
      const hasPayForm =
        (await page.locator('input[name=cardNumber]').count()) > 0 ||
        (await page.locator('input[name=email]').count()) > 0;
      await page.screenshot({
        path: path.join(out, 'screens', `${shot}.png`),
      });
      return {
        httpStatus: response?.status() ?? 0,
        text,
        hasPayForm,
        finalUrl: page.url().replace(/[?#].*$/, ''),
      };
    } finally {
      await context.close().catch(() => undefined);
    }
  }

  /**
   * @param {string} id
   * @param {boolean} ok
   * @param {string} detail
   * @param {Record<string, unknown>} [data]
   */
  const check = (id, ok, detail, data) => {
    record(id, ok ? 'PASS' : 'FAIL', detail, data);
    if (!ok) exitCode = 2;
  };

  /**
   * @param {Awaited<ReturnType<typeof buy>>} r
   * @param {number} amount
   */
  const paidAt = (r, amount) =>
    r.ok && r.status === 'complete' && r.paid === 'paid' && r.amount === amount;

  const t0 = Date.now();
  const deadlineA = Math.floor((t0 + DEADLINE_MINUTES * 60_000) / 1000) * 1000;
  const fileA = makeShop('a', {
    capacity: 50,
    deadlineEpochMs: deadlineA,
    dayOffset: 0,
  });
  const fileB = makeShop('b', {
    capacity: 3,
    deadlineEpochMs: Date.now() + 7 * 86_400_000,
    dayOffset: 1,
  });
  log(
    `workshop A ${fileA.slug}: capacity 50, early 50.00, standard 65.00, deadline ${fileA.earlyBird.deadline.at} Los Angeles (${new Date(deadlineA).toISOString()})`,
  );
  log(
    `workshop B ${fileB.slug}: capacity 3, deadline ${fileB.earlyBird.deadline.at} Los Angeles`,
  );

  // ---------- A before the cut-off ----------
  const a1 = await syncLogged('a', ['--apply'], 'sync-a-1-apply');
  const sa = await state('a');
  check(
    'A0 first sync makes two links from one pool of 50',
    a1.code === 0 &&
      sa.early[0]?.active === true &&
      sa.standard[0]?.active === true &&
      sa.early[0].limit === 49 &&
      sa.standard[0].limit === 1,
    `exit ${String(a1.code)}; early limit ${String(sa.early[0]?.limit)}, standard limit ${String(sa.standard[0]?.limit)}`,
    { state: sa },
  );
  const verify1 = await syncLogged('a', ['--check'], 'verify-a-1');
  check(
    'A0b verify is in sync after the first sync',
    verify1.code === 0 && verify1.output.includes('in sync'),
    `exit ${String(verify1.code)}`,
  );

  const earlyUrl = sa.early[0]?.url;
  const stdUrl = sa.standard[0]?.url;
  if (earlyUrl === undefined || stdUrl === undefined) {
    throw new Error('workshop A has no links, stopping');
  }
  const a2 = await buy(earlyUrl, `early-${runId}@example.com`, 'a1-early-paid');
  check(
    'A1 the early link pays 50.00 before the cut-off',
    paidAt(a2, 5000),
    `session ${String(a2.session)} ${String(a2.status)}/${String(a2.paid)} amount_total ${String(a2.amount)}; page showed "${String(a2.shownTotal)}"`,
    { buy: a2 },
  );
  const a3 = await buy(stdUrl, `std-${runId}@example.com`, 'a2-standard-paid');
  check(
    'A2 the standard link pays 65.00 before the cut-off',
    paidAt(a3, 6500),
    `session ${String(a3.session)} ${String(a3.status)}/${String(a3.paid)} amount_total ${String(a3.amount)}; page showed "${String(a3.shownTotal)}"`,
    { buy: a3 },
  );
  const afterBuys = await state('a');
  record(
    'A2b state after one sale on each link',
    'PASS',
    `early count ${String(afterBuys.early[0]?.count)} limit ${String(afterBuys.early[0]?.limit)} active ${String(afterBuys.early[0]?.active)}; standard count ${String(afterBuys.standard[0]?.count)} limit ${String(afterBuys.standard[0]?.limit)} active ${String(afterBuys.standard[0]?.active)}`,
    { state: afterBuys },
  );

  // Does Stripe accept a limit equal to the count?
  const earlyId = afterBuys.early[0]?.id;
  const earlyCount = afterBuys.early[0]?.count ?? 0;
  if (earlyId !== undefined && earlyCount >= 1) {
    let outcome;
    try {
      const updated = await stripe.paymentLinks.update(earlyId, {
        restrictions: { completed_sessions: { limit: earlyCount } },
      });
      outcome = `accepted: limit ${String(updated.restrictions?.completed_sessions.limit)}, count ${String(updated.restrictions?.completed_sessions.count)}, active ${String(updated.active)}`;
      record('A3 Stripe accepts a limit equal to the count', 'PASS', outcome);
    } catch (error) {
      outcome = `refused: ${message(error)}`;
      record('A3 Stripe accepts a limit equal to the count', 'FAIL', outcome);
    }
    const after = await state('a');
    log(
      `   after the experiment: early active ${String(after.early[0]?.active)} limit ${String(after.early[0]?.limit)} count ${String(after.early[0]?.count)}`,
    );
  } else {
    record(
      'A3 Stripe accepts a limit equal to the count',
      'CANNOT',
      'the early link has no sale to lower the limit to',
    );
  }

  const a4 = await syncLogged('a', ['--apply'], 'sync-a-2-after-sales');
  const sa2 = await state('a');
  const orderLines = a4.output
    .split('\n')
    .filter((l) => /^\s+(~|\+|-) /.test(l));
  log(`   plan after sales:\n${orderLines.join('\n')}`);
  check(
    'A4 after sales the sync restores both limits to count plus share',
    a4.code === 0 &&
      sa2.early[0]?.limit === 1 + 47 &&
      sa2.standard[0]?.limit === 1 + 1 &&
      sa2.early[0].active &&
      sa2.standard[0].active,
    `early limit ${String(sa2.early[0]?.limit)} count ${String(sa2.early[0]?.count)} active ${String(sa2.early[0]?.active)}; standard limit ${String(sa2.standard[0]?.limit)} count ${String(sa2.standard[0]?.count)} active ${String(sa2.standard[0]?.active)} (expected 48 and 2, pool 50 minus 2 sold = 48 left, standard share 1)`,
    { state: sa2 },
  );

  // ---------- B shared capacity, while A waits for its cut-off ----------
  const b1 = await syncLogged('b', ['--apply'], 'sync-b-1-apply');
  const sb = await state('b');
  check(
    'B0 capacity 3 starts as early limit 2 and standard limit 1',
    b1.code === 0 && sb.early[0]?.limit === 2 && sb.standard[0]?.limit === 1,
    `early limit ${String(sb.early[0]?.limit)}, standard limit ${String(sb.standard[0]?.limit)}`,
    { state: sb },
  );
  const bStdUrl = sb.standard[0]?.url;
  const bEarlyUrl = sb.early[0]?.url;
  if (bStdUrl === undefined || bEarlyUrl === undefined) {
    throw new Error('workshop B has no links, stopping');
  }
  const b2 = await buy(bStdUrl, `b-std1-${runId}@example.com`, 'b1-standard-1');
  check(
    'B1 the standard link sells its one place at 65.00',
    paidAt(b2, 6500),
    `session ${String(b2.session)} amount_total ${String(b2.amount)}`,
    { buy: b2 },
  );
  const sb1 = await state('b');
  record(
    'B1b state after the standard sale',
    'PASS',
    `standard count ${String(sb1.standard[0]?.count)} limit ${String(sb1.standard[0]?.limit)} active ${String(sb1.standard[0]?.active)}; early count ${String(sb1.early[0]?.count)} limit ${String(sb1.early[0]?.limit)} active ${String(sb1.early[0]?.active)}`,
    { state: sb1 },
  );
  const dry = await syncLogged('b', [], 'sync-b-2-dry-run');
  const dryPlan = dry.output.split('\n').filter((l) => /^\s+(~|\+|-) /.test(l));
  log(`   dry run plan after the standard sale:\n${dryPlan.join('\n')}`);
  const applied = await syncLogged('b', ['--apply'], 'sync-b-3-apply');
  const sb2 = await state('b');
  const lowerIndex = dryPlan.findIndex((l) =>
    l.includes(sb2.early[0]?.id ?? '?'),
  );
  const raiseIndex = dryPlan.findIndex((l) =>
    l.includes(sb2.standard[0]?.id ?? '?'),
  );
  check(
    'B2 the sync lowers the early limit before it raises the standard limit',
    applied.code === 0 &&
      sb2.early[0]?.limit === 1 &&
      sb2.standard[0]?.limit === 2 &&
      sb2.standard[0].active &&
      lowerIndex !== -1 &&
      raiseIndex !== -1 &&
      lowerIndex < raiseIndex,
    `plan order: early update at line ${String(lowerIndex + 1)}, standard update at line ${String(raiseIndex + 1)}; result early limit ${String(sb2.early[0]?.limit)}, standard limit ${String(sb2.standard[0]?.limit)} active ${String(sb2.standard[0]?.active)} (one place sold, 2 left: 1 each)`,
    { plan: dryPlan, state: sb2 },
  );
  const [b3, b4] = await Promise.all([
    buy(
      sb2.early[0]?.url ?? '',
      `b-early-${runId}@example.com`,
      'b2-early-last',
    ),
    buy(
      sb2.standard[0]?.url ?? '',
      `b-std2-${runId}@example.com`,
      'b3-standard-last',
    ),
  ]);
  const sessionsB = [];
  for (const link of [...sb2.early, ...sb2.standard]) {
    const { data } = await stripe.checkout.sessions.list({
      payment_link: link.id,
      limit: 100,
    });
    sessionsB.push(
      ...data.filter(
        (s) => s.status === 'complete' && s.payment_status === 'paid',
      ),
    );
  }
  check(
    'B3 two buyers take the last two places at the same moment, one per link',
    b3.ok && b4.ok && sessionsB.length === 3,
    `early buyer ${b3.ok ? `session ${String(b3.session)} ${String(b3.amount)}` : String(b3.error)}; standard buyer ${b4.ok ? `session ${String(b4.session)} ${String(b4.amount)}` : String(b4.error)}; completed paid sessions across both links: ${String(sessionsB.length)} of capacity 3`,
    { early: b3, standard: b4 },
  );
  const earlyDead = await look(sb2.early[0]?.url ?? bEarlyUrl, 'b4-early-full');
  const stdDead = await look(
    sb2.standard[0]?.url ?? bStdUrl,
    'b5-standard-full',
  );
  check(
    'B4 once 3 are sold neither link takes a fourth buyer',
    !earlyDead.hasPayForm && !stdDead.hasPayForm,
    `early page: "${earlyDead.text.slice(0, 120)}" (pay form ${String(earlyDead.hasPayForm)}); standard page: "${stdDead.text.slice(0, 120)}" (pay form ${String(stdDead.hasPayForm)})`,
    { early: earlyDead, standard: stdDead },
  );
  await syncLogged('b', ['--apply'], 'sync-b-4-final');
  const sb3 = await state('b');
  const totalB = [...sb3.early, ...sb3.standard].reduce(
    (n, l) => n + l.count,
    0,
  );
  check(
    'B5 total completed never exceeds capacity 3',
    totalB === 3 && sessionsB.length === 3,
    `counts early ${String(sb3.early.map((l) => l.count))} standard ${String(sb3.standard.map((l) => l.count))}, sum ${String(totalB)}; active early ${String(sb3.early[0]?.active)}, active standard ${String(sb3.standard[0]?.active)}`,
    { state: sb3 },
  );
  const verifyB = await syncLogged('b', ['--check'], 'verify-b');
  check(
    'B6 verify is in sync for the sold-out workshop',
    verifyB.code === 0 && verifyB.output.includes('in sync'),
    `exit ${String(verifyB.code)}`,
  );

  // ---------- D the last place goes to the early link ----------
  makeShop('d', {
    capacity: 2,
    deadlineEpochMs: Date.now() + 7 * 86_400_000,
    dayOffset: 2,
  });
  await syncLogged('d', ['--apply'], 'sync-d-1-apply');
  const sd = await state('d');
  check(
    'D0 capacity 2 starts as one place on each link',
    sd.early[0]?.limit === 1 && sd.standard[0]?.limit === 1,
    `early limit ${String(sd.early[0]?.limit)}, standard limit ${String(sd.standard[0]?.limit)}`,
    { state: sd },
  );
  const d1 = await buy(
    sd.standard[0]?.url ?? '',
    `d-std-${runId}@example.com`,
    'd1-standard-first',
  );
  check(
    'D1 the standard link sells one place at 65.00',
    paidAt(d1, 6500),
    `session ${String(d1.session)} amount_total ${String(d1.amount)}`,
    { buy: d1 },
  );
  const dDry = await syncLogged('d', [], 'sync-d-2-dry-run');
  log(
    `   dry run plan with one place left:\n${dDry.output
      .split('\n')
      .filter((l) => /^\s+(~|\+|-) /.test(l) || l.includes('no changes'))
      .join('\n')}`,
  );
  await syncLogged('d', ['--apply'], 'sync-d-3-apply');
  const sd2 = await state('d');
  check(
    'D2 with one place left the early link holds it and the standard link is shut',
    sd2.early[0]?.active === true &&
      sd2.early[0].limit === 1 &&
      sd2.standard[0]?.active === false,
    `early active ${String(sd2.early[0]?.active)} limit ${String(sd2.early[0]?.limit)}; standard active ${String(sd2.standard[0]?.active)} limit ${String(sd2.standard[0]?.limit)} count ${String(sd2.standard[0]?.count)}`,
    { state: sd2 },
  );
  const stdShut = await look(sd2.standard[0]?.url ?? '', 'd2-standard-shut');
  record(
    'D2b what the shut standard link shows while the last place is early',
    stdShut.hasPayForm ? 'FAIL' : 'PASS',
    `page text: "${stdShut.text.slice(0, 160)}"`,
    { page: stdShut },
  );
  const d3 = await buy(
    sd2.early[0]?.url ?? '',
    `d-early-${runId}@example.com`,
    'd3-early-last',
  );
  check(
    'D3 the last place sells at the early price, 50.00',
    paidAt(d3, 5000),
    `session ${String(d3.session)} amount_total ${String(d3.amount)}`,
    { buy: d3 },
  );
  // A third buyer straight after the last sale, before the link reads inactive.
  const d3c = await buy(
    sd2.early[0]?.url ?? '',
    `d-third-${runId}@example.com`,
    'd3c-third-buyer',
  );
  const paidD = [];
  for (const link of [...sd2.early, ...sd2.standard]) {
    const { data } = await stripe.checkout.sessions.list({
      payment_link: link.id,
      limit: 100,
    });
    paidD.push(
      ...data.filter(
        (x) => x.status === 'complete' && x.payment_status === 'paid',
      ),
    );
  }
  check(
    'D3c a third buyer right after the last sale does not get a place',
    !d3c.ok && paidD.length === 2,
    `third buyer ${d3c.ok ? `PAID session ${String(d3c.session)}` : `not completed (${String(d3c.error)})`}; paid sessions on both links: ${String(paidD.length)} of capacity 2`,
    { third: d3c },
  );
  const polled = Date.now();
  let sd3 = await state('d');
  const closedAtOnce = sd3.early[0]?.active === false;
  while (sd3.early[0]?.active !== false && Date.now() - polled < 60_000) {
    await sleep(3000);
    sd3 = await state('d');
  }
  record(
    'D3b Stripe closes a link when its count reaches its limit',
    sd3.early[0]?.active === false ? 'PASS' : 'FAIL',
    closedAtOnce
      ? 'closed when read right after the sale'
      : `still open when read right after the sale; closed after ${String(Math.round((Date.now() - polled) / 1000))} s of polling: ${String(sd3.early[0]?.active === false)}`,
    { state: sd3 },
  );
  const earlyFull = await look(sd3.early[0]?.url ?? '', 'd4-early-full');
  check(
    'D4 after two sales neither link takes a third buyer, total 2 of 2',
    !earlyFull.hasPayForm &&
      (sd3.early[0]?.count ?? 0) + (sd3.standard[0]?.count ?? 0) === 2,
    `counts early ${String(sd3.early[0]?.count)} standard ${String(sd3.standard[0]?.count)}; early page: "${earlyFull.text.slice(0, 160)}"`,
    { state: sd3 },
  );
  const verifyD = await syncLogged('d', ['--check'], 'verify-d');
  check(
    'D5 verify is in sync for the full workshop',
    verifyD.code === 0 && verifyD.output.includes('in sync'),
    `exit ${String(verifyD.code)}`,
  );

  // ---------- A across the cut-off ----------
  const wait = deadlineA + 6000 - Date.now();
  if (wait > 0) {
    log(`waiting ${String(Math.round(wait / 1000))} s for the cut-off of A`);
    await sleep(wait);
  }
  const preSync = await look(
    sa2.early[0]?.url ?? earlyUrl,
    'c0-early-before-sync',
  );
  record(
    'C0 the saved early address after the deadline but before any sync',
    preSync.hasPayForm ? 'PASS' : 'CANNOT',
    `the early link still opens a pay form: ${String(preSync.hasPayForm)}. This is the window the job closes. Page: "${preSync.text.slice(0, 120)}"`,
    { page: preSync },
  );
  const c1 = await syncLogged('a', ['--apply'], 'sync-a-3-after-cutoff');
  const sa3 = await state('a');
  const earlyPrice = sa3.prices.find((p) => p.amount === 5000);
  check(
    'C1 the sync after the cut-off deactivates the early link and its price',
    c1.code === 0 &&
      sa3.early[0]?.active === false &&
      earlyPrice?.active === false,
    `early link active ${String(sa3.early[0]?.active)}, early price active ${String(earlyPrice?.active)}`,
    { state: sa3 },
  );
  check(
    'C2 the standard link takes the whole remaining pool after the cut-off',
    sa3.standard[0]?.active === true &&
      sa3.standard[0].limit === sa3.standard[0].count + 48,
    `standard count ${String(sa3.standard[0]?.count)} limit ${String(sa3.standard[0]?.limit)} (expected count + 48 = ${String((sa3.standard[0]?.count ?? 0) + 48)})`,
    { state: sa3 },
  );
  const dead = await look(
    sa3.early[0]?.url ?? earlyUrl,
    'c1-early-after-cutoff',
  );
  check(
    'C3 the saved early address refuses a buyer after the cut-off',
    !dead.hasPayForm,
    `HTTP ${String(dead.httpStatus)}, pay form present ${String(dead.hasPayForm)}`,
    { page: dead },
  );
  const wanted = 'This early-bird link is closed';
  record(
    'C4 the dead early page shows the custom inactive_message',
    dead.text.includes(wanted) ? 'PASS' : 'FAIL',
    `page text: "${dead.text.slice(0, 200)}"; link inactive_message: "${String(sa3.early[0]?.message)}"`,
    { page: dead },
  );
  if (!dead.text.includes(wanted)) exitCode = 2;
  const std = await look(
    sa3.standard[0]?.url ?? stdUrl,
    'c2-standard-after-cutoff',
  );
  record(
    'C5 the standard link still opens a pay form after the cut-off',
    std.hasPayForm ? 'PASS' : 'FAIL',
    `pay form ${String(std.hasPayForm)}`,
  );
  const cBuy = await buy(
    sa3.standard[0]?.url ?? stdUrl,
    `late-${runId}@example.com`,
    'c3-standard-late-paid',
  );
  check(
    'C6 the standard link pays 65.00 after the cut-off',
    paidAt(cBuy, 6500),
    `session ${String(cBuy.session)} amount_total ${String(cBuy.amount)}`,
    { buy: cBuy },
  );
  const verifyA = await syncLogged('a', ['--check'], 'verify-a-2-after-cutoff');
  check(
    'C7 verify is in sync after the cut-off',
    verifyA.code === 0 && verifyA.output.includes('in sync'),
    `exit ${String(verifyA.code)}`,
  );
  const again = await syncLogged('a', ['--apply'], 'sync-a-4-idempotent');
  check(
    'C8 a second sync after the cut-off writes nothing',
    again.output.includes('write calls: 0'),
    again.output.split('\n').find((l) => l.startsWith('write calls')) ??
      'no line',
  );
} catch (error) {
  exitCode = 1;
  log(`early-bird-proof stopped: ${message(error)}`);
} finally {
  try {
    const stripe = stripeClient;
    if (stripe !== undefined) {
      const archived = [];
      for (const { workshop, product } of shops.values()) {
        const links = await stripe.paymentLinks.list({ limit: 100 });
        for (const link of links.data) {
          if (link.metadata.workshop === workshop && link.active) {
            await stripe.paymentLinks.update(link.id, { active: false });
            archived.push(`link ${link.id}`);
          }
        }
        const prices = await stripe.prices.list({ product, limit: 20 });
        for (const price of prices.data) {
          if (price.active) {
            await stripe.prices.update(price.id, { active: false });
            archived.push(`price ${price.id}`);
          }
        }
        await stripe.products.update(product, { active: false });
        archived.push(`product ${product}`);
      }
      log(`cleanup archived: ${archived.join(', ') || 'nothing'}`);
    }
  } catch (error) {
    log(`cleanup failed: ${message(error)}`);
    exitCode = 1;
  }
  await browserHandle?.close().catch(() => undefined);
  closeThanks();
  await server.close();
}
process.exitCode = exitCode;
