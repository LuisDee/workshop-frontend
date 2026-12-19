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

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = loadEnv('development', root, '');
const secret = env.STRIPE_SECRET_KEY;
const THANKS_PORT = 47389;
const APP = `http://localhost:${String(THANKS_PORT)}`;
const WAIT = 30_000;
const out = path.join(root, 'docs/evidence/6.15/open-session');
const DEADLINE_SECONDS = Number(env.DEADLINE_SECONDS ?? 200);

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
    slug: `eb615os-${key}-${runId}`,
    start: { at: `${day}T12:00:00`, zone: 'America/Los_Angeles' },
    end: { at: `${day}T16:00:00`, zone: 'America/Los_Angeles' },
    capacity: spec.capacity,
    stripeLookupKey: `eb615os-${key}-${runId}`,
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
    throw new Error('open-session-proof never runs against production');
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
    const dir = mkdtempSync(path.join(os.tmpdir(), `eb615os-${key}-`));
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
      const fullName = page.locator('#individualName');
      if ((await fullName.count()) > 0) await fullName.fill('Test Buyer');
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
   * Opens a link, fills the card, does NOT press pay.
   * @param {string} url
   * @param {string} email
   */
  async function prepare(url, email) {
    const context = await browser.newContext({
      viewport: { width: 700, height: 600 },
    });
    const page = await context.newPage();
    /** @type {{ sessionId?: string; confirms: string[] }} */
    const seen = { confirms: [] };
    page.on('response', (response) => {
      const url = response.url();
      const id = /payment_pages\/(cs_test_[A-Za-z0-9]+)/.exec(url)?.[1];
      if (id !== undefined) seen.sessionId = id;
      if (/payment_pages\/cs_test_[A-Za-z0-9]+\/confirm/.test(url)) {
        void response
          .text()
          .then((body) => {
            seen.confirms.push(
              `HTTP ${String(response.status())} ${body.replace(/\s+/g, ' ').slice(0, 300)}`,
            );
          })
          .catch(() => undefined);
      }
    });
    await page.goto(url, { timeout: WAIT });
    await page.waitForSelector('input[name=cardNumber]', { timeout: WAIT });
    await page.waitForTimeout(1500);
    await page.fill('input[name=email]', email);
    await page.fill('input[name=cardNumber]', '4242424242424242');
    await page.fill('input[name=cardExpiry]', '12 / 30');
    await page.fill('input[name=cardCvc]', '123');
    await page.fill('input[name=billingName]', 'Test Buyer');
    const fullName = page.locator('#individualName');
    if ((await fullName.count()) > 0) await fullName.fill('Test Buyer');
    const postcode = page.locator('input[name=billingPostalCode]');
    if ((await postcode.count()) > 0) await postcode.fill('90210');
    return { context, page, seen };
  }

  /**
   * Presses pay on a prepared page and reads what happened.
   * @param {Awaited<ReturnType<typeof prepare>>} prepared
   * @param {string} shot
   */
  async function pressPay(prepared, shot) {
    const { page, context, seen } = prepared;
    const sessionId = seen.sessionId;
    try {
      await page
        .locator('[data-testid="hosted-payment-submit-button"]')
        .click({ timeout: 10_000 });
      let redirected = true;
      try {
        await page.waitForURL(`${APP}/thanks/?session_id=*`, { timeout: WAIT });
      } catch {
        redirected = false;
      }
      await page.waitForTimeout(1500);
      const text = (
        await page
          .locator('body')
          .innerText()
          .catch(() => '')
      )
        .replace(/\s+/g, ' ')
        .trim()
        .slice(-600);
      await page
        .screenshot({ path: path.join(out, 'screens', `${shot}.png`) })
        .catch(() => undefined);
      const finalId =
        new URL(page.url()).searchParams.get('session_id') ?? sessionId;
      let session;
      if (finalId !== undefined) {
        const s = await stripe.checkout.sessions.retrieve(finalId);
        session = {
          id: s.id,
          status: s.status,
          paid: s.payment_status,
          amount: s.amount_total,
          paymentLink: s.payment_link,
        };
      }
      return { redirected, text, session, sessionId, confirms: seen.confirms };
    } finally {
      await context.close().catch(() => undefined);
    }
  }

  /** @param {string} linkId */
  async function completedOn(linkId) {
    const sessions = await stripe.checkout.sessions.list({
      payment_link: linkId,
      limit: 100,
    });
    return sessions.data.filter(
      (s) => s.status === 'complete' && s.payment_status === 'paid',
    ).length;
  }

  const t0 = Date.now();
  const deadline = Math.floor((t0 + DEADLINE_SECONDS * 1000) / 1000) * 1000;
  for (const key of ['r1', 'r2']) {
    makeShop(key, {
      capacity: 4,
      deadlineEpochMs: deadline,
      dayOffset: key === 'r1' ? 2 : 3,
    });
  }
  makeShop('c2', { capacity: 2, deadlineEpochMs: deadline, dayOffset: 4 });
  log(
    `deadline ${new Date(deadline).toISOString()} (${String(DEADLINE_SECONDS)} s after start); shops r1 r2 capacity 4, c2 capacity 2`,
  );

  for (const key of ['r1', 'r2', 'c2']) {
    const r = await syncLogged(key, ['--apply'], `sync-${key}-1-apply`);
    if (r.code !== 0)
      throw new Error(`first sync of ${key} exit ${String(r.code)}`);
  }
  const s1 = await state('r1');
  const s2 = await state('r2');
  const sc = await state('c2');
  log(
    `r1 early limit ${String(s1.early[0]?.limit)} std ${String(s1.standard[0]?.limit)}; r2 early ${String(s2.early[0]?.limit)} std ${String(s2.standard[0]?.limit)}; c2 early ${String(sc.early[0]?.limit)} std ${String(sc.standard[0]?.limit)}`,
  );

  // case 2 set-up: one standard sale, then open the early session and fill
  const c2std = await buy(
    sc.standard[0]?.url ?? '',
    `c2std-${runId}@example.com`,
    'c2-standard-first',
  );
  log(`c2 standard sale: ${JSON.stringify(c2std)}`);
  const open1 = await prepare(
    s1.early[0]?.url ?? '',
    `r1-${runId}@example.com`,
  );
  const open2 = await prepare(
    s2.early[0]?.url ?? '',
    `r2-${runId}@example.com`,
  );
  const openC = await prepare(
    sc.early[0]?.url ?? '',
    `c2early-${runId}@example.com`,
  );
  log(
    `open sessions: r1 ${String(open1.seen.sessionId)}, r2 ${String(open2.seen.sessionId)}, c2 ${String(openC.seen.sessionId)}; ${String(Math.round((deadline - Date.now()) / 1000))} s to the deadline`,
  );

  const wait = deadline + 4000 - Date.now();
  if (wait > 0) {
    log(`waiting ${String(Math.round(wait / 1000))} s for the deadline`);
    await sleep(wait);
  }

  const deactivated = {};
  for (const key of ['r1', 'r2', 'c2']) {
    const r = await syncLogged(
      key,
      ['--apply'],
      `sync-${key}-2-after-deadline`,
    );
    const st = await state(key);
    deactivated[key] = st;
    log(
      `${key} sync exit ${String(r.code)}: early active ${String(st.early[0]?.active)} count ${String(st.early[0]?.count)}; standard active ${String(st.standard[0]?.active)} count ${String(st.standard[0]?.count)} limit ${String(st.standard[0]?.limit)}`,
    );
  }
  await sleep(6000);
  for (const key of ['r1', 'r2', 'c2']) {
    const st = await state(key);
    log(
      `${key} six seconds later: early active ${String(st.early[0]?.active)}`,
    );
  }

  /** @type {[string, Awaited<ReturnType<typeof prepare>>, string][]} */
  const toPay = [
    ['r1', open1, 'r1-after-pay'],
    ['r2', open2, 'r2-after-pay'],
    ['c2', openC, 'c2-early-after-pay'],
  ];
  for (const [key, prepared, shot] of toPay) {
    const result = await pressPay(prepared, shot);
    const st = await state(key);
    const earlyId = st.early[0]?.id ?? '';
    const completed = await completedOn(earlyId);
    const paid =
      result.session?.status === 'complete' && result.session.paid === 'paid';
    record(
      `${key} open early session paid after deactivation`,
      result.session === undefined ? 'CANNOT' : paid ? 'FAIL' : 'PASS',
      `${paid ? 'OPEN SESSION PAID AFTER DEACTIVATION' : 'payment did not complete'}: session ${String(result.session?.id)} status ${String(result.session?.status)} payment_status ${String(result.session?.paid)} amount_total ${String(result.session?.amount)}; thanks redirect ${String(result.redirected)}; early link active ${String(st.early[0]?.active)} count ${String(st.early[0]?.count)}; paid sessions on early link ${String(completed)}; confirm calls: ${JSON.stringify(result.confirms)}; page text: "${result.text.slice(-500)}"`,
      { result, state: st },
    );
    if (key === 'c2') {
      const std = await buy(
        st.standard[0]?.url ?? '',
        `c2late-${runId}@example.com`,
        'c2-standard-last',
      );
      const early = await completedOn(st.early[0]?.id ?? '');
      const standard = await completedOn(st.standard[0]?.id ?? '');
      const total = early + standard;
      record(
        'c2 total completed against capacity 2',
        total <= 2 ? 'PASS' : 'FAIL',
        `standard buyer after the early session: ${JSON.stringify(std)}; paid sessions early ${String(early)} standard ${String(standard)} total ${String(total)} of capacity 2; standard link count ${String((await state('c2')).standard[0]?.count)}`,
        { std, early, standard },
      );
    }
  }
} catch (error) {
  exitCode = 1;
  log(`open-session-proof stopped: ${message(error)}`);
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
