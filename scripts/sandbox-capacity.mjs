import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import net from 'node:net';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import Stripe from 'stripe';
import { createServer, loadEnv } from 'vite';
import {
  WAIT,
  driveBrowser,
  fillCheckout,
  findSession,
} from './lib/checkout-driver.mjs';
import { exec, makeCopy, removeCopy } from './lib/scratch-copy.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = loadEnv('development', root, '');
const secret = env.STRIPE_SECRET_KEY;
const realDir = path.join(root, 'src/content/workshops');
const REFUSAL_TEXT = /can no longer accept payments/i;
const TERMS_TEXT = /agree to .*terms to complete your transaction/i;

/** @param {number} ms */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** @param {unknown} error */
const message = (error) =>
  (error instanceof Error ? error.message : String(error))
    .split('\n')
    .slice(0, 2)
    .join(' ')
    .slice(0, 300);

/** @param {string[]} argv */
function parseArgs(argv) {
  /** @type {{ capacity: number; out: string | undefined }} */
  const options = { capacity: 2, out: undefined };
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i];
    const value = argv[i + 1];
    if (value === undefined) throw new Error(`${String(flag)} needs a value`);
    if (flag === '--capacity') options.capacity = Number.parseInt(value, 10);
    else if (flag === '--out') options.out = path.resolve(value);
    else throw new Error(`unknown flag ${String(flag)}`);
  }
  if (!Number.isInteger(options.capacity) || options.capacity < 1) {
    throw new Error('--capacity needs a whole number of 1 or more');
  }
  if (options.capacity > 5) {
    throw new Error(
      '--capacity above 5 means more checkouts than a proof needs',
    );
  }
  return { capacity: options.capacity, out: options.out };
}

function freePort() {
  return new Promise(
    (/** @type {(port: number) => void} */ resolve, reject) => {
      const server = net.createServer();
      server.on('error', reject);
      server.listen(0, () => {
        const address = server.address();
        server.close(() => {
          if (address === null || typeof address === 'string') {
            reject(new Error('no free port'));
          } else resolve(address.port);
        });
      });
    },
  );
}

/** @param {string} url @param {number} timeoutMs */
async function waitForSite(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const answer = await fetch(url).catch(() => undefined);
    if (answer?.ok === true) return;
    await sleep(1000);
  }
  throw new Error(
    `nothing answered at ${url} in ${String(timeoutMs / 1000)} s`,
  );
}

const parsed = parseArgs(process.argv.slice(2));
const runId = Date.now().toString(36);
const options = {
  capacity: parsed.capacity,
  out: parsed.out ?? path.join(root, 'evidence/capacity-proof', runId),
};
mkdirSync(options.out, { recursive: true });
const server = await createServer({
  root,
  appType: 'custom',
  server: { middlewareMode: true },
  logLevel: 'error',
  optimizeDeps: { noDiscovery: true },
});

/** @type {import('../src/capacity/proof').Step[]} */
const steps = [];
/** @type {string[]} */
const notes = [];
const scratch = {
  productIds: /** @type {string[]} */ ([]),
  priceIds: /** @type {string[]} */ ([]),
  linkIds: /** @type {string[]} */ ([]),
};
const buyers =
  /** @type {{ email: string; paid: boolean; failures: string[] }[]} */ ([]);
const hashes = { before: '', after: '' };
/** @type {import('../src/capacity/proof').Snapshot | undefined} */
let before;
/** @type {import('../src/capacity/proof').RealIds | undefined} */
let realIds;
/** @type {import('../src/capacity/proof').SnapshotKey | undefined} */
let realKey;
let accountId = 'unknown';
/** @type {(line: string) => void} */
let say = (line) => {
  console.log(line);
};
/** @type {import('node:child_process').ChildProcess | undefined} */
let site;
/** @type {import('playwright').Browser | undefined} */
let browser;
/** @type {{ parent: string; dir: string } | undefined} */
let copy;
/** @type {import('../src/stripe/gateway').StripeGateway | undefined} */
let gateway;
/** @type {typeof import('../src/capacity/proof') | undefined} */
let proof;

try {
  /** @type {typeof import('../src/env/guard')} */
  const guard = await server.ssrLoadModule('/src/env/guard.ts');
  say = (line) => {
    console.log(guard.scrubKeys(line, secret));
  };
  proof = await server.ssrLoadModule('/src/capacity/proof.ts');
  const p = proof;
  /** @type {typeof import('../src/env/parse')} */
  const parse = await server.ssrLoadModule('/src/env/parse.ts');
  /** @type {typeof import('../src/lib/workshop-files')} */
  const files = await server.ssrLoadModule('/src/lib/workshop-files.ts');
  /** @type {typeof import('../src/stripe/real')} */
  const real = await server.ssrLoadModule('/src/stripe/real.ts');
  /** @type {typeof import('../src/stripe/desired')} */
  const desired = await server.ssrLoadModule('/src/stripe/desired.ts');
  /** @type {typeof import('../src/stripe/gateway')} */
  const gatewayModule = await server.ssrLoadModule('/src/stripe/gateway.ts');
  /** @type {typeof import('../src/stripe/buy-check')} */
  const check = await server.ssrLoadModule('/src/stripe/buy-check.ts');
  /** @type {typeof import('../src/availability/parse')} */
  const availabilityParse = await server.ssrLoadModule(
    '/src/availability/parse.ts',
  );
  /** @type {typeof import('../src/stripe/generation')} */
  const generation = await server.ssrLoadModule('/src/stripe/generation.ts');

  const verdict = p.refuseKey(env);
  if (!verdict.ok) {
    steps.push(p.step('key', { ok: true }, { ok: false }, verdict.message));
    throw new Error(verdict.message);
  }
  const key = String(secret);
  gateway = real.createRealGateway(key);
  const reader = gatewayModule.readOnly(gateway);
  const account = await reader.account();
  const config = parse.parseEnvironment(env);
  const pinned = guard.PINNED_ACCOUNTS[config.environment];
  accountId = account.id;
  steps.push(
    p.step(
      'key',
      { ok: true, account: pinned },
      {
        ok: pinned !== undefined && account.id === pinned,
        account: account.id,
      },
      `environment ${verdict.environment}`,
    ),
  );
  if (pinned === undefined || account.id !== pinned) {
    throw new Error(`the key belongs to ${account.id}, not the pinned account`);
  }
  const stripe = new Stripe(key, { apiVersion: real.API_VERSION });

  const realFiles = readdirSync(realDir).filter((n) => n.endsWith('.json'));
  if (realFiles.length !== 1) {
    throw new Error(
      `the real workshop folder holds ${String(realFiles.length)} files, the proof needs exactly one`,
    );
  }
  const [realWorkshop] = files.loadWorkshops(realDir);
  if (realWorkshop === undefined) throw new Error('no real workshop file');
  /** @type {unknown} */
  const raw = JSON.parse(
    readFileSync(path.join(realDir, String(realFiles[0])), 'utf8'),
  );
  if (typeof raw !== 'object' || raw === null) {
    throw new Error('the real workshop file is not an object');
  }
  /** @type {Record<string, unknown>} */
  const base = { ...raw };
  const realProductId = desired.productIdOf(realWorkshop.slug);
  realKey = {
    lookupKey: realWorkshop.stripeLookupKey,
    productId: realProductId,
    couponId: desired.testCouponId(
      realWorkshop.stripeLookupKey,
      realWorkshop.testBooking.limit,
    ),
  };
  before = await p.readReal(reader, realKey);
  hashes.before = createHash('sha256')
    .update(p.canonical(before))
    .digest('hex');
  realIds = {
    slug: realWorkshop.slug,
    lookupKey: realWorkshop.stripeLookupKey,
    productId: realProductId,
    priceIds: before.prices.map((x) => x.id),
    linkIds: before.links.map((x) => x.id),
  };
  const found = p.realExists(before);
  steps.push(
    p.step(
      'real-before',
      { product: true, prices: true, links: true },
      found,
      hashes.before,
    ),
  );
  if (!isDeepStrictEqual(found, { product: true, prices: true, links: true })) {
    throw new Error(
      'the real workshop is not in the sandbox, nothing to protect',
    );
  }

  const port = await freePort();
  const origin = `http://localhost:${String(port)}`;
  const scratchFile = p.scratchWorkshop(base, runId, options.capacity);
  copy = await makeCopy(root, 'capacity-proof-');
  const copyWorkshops = path.join(copy.dir, 'src/content/workshops');
  const scratchName = `${String(scratchFile.slug)}.json`;
  const scratchDir = path.join(copy.parent, 'scratch-workshops');
  mkdirSync(scratchDir);
  const body = `${JSON.stringify(scratchFile, null, 2)}\n`;
  writeFileSync(path.join(scratchDir, scratchName), body);
  for (const name of readdirSync(copyWorkshops)) {
    rmSync(path.join(copyWorkshops, name));
  }
  writeFileSync(path.join(copyWorkshops, scratchName), body);
  const [workshop] = files.loadWorkshops(scratchDir);
  if (workshop === undefined)
    throw new Error('the scratch workshop is unreadable');
  scratch.productIds.push(`workshop-${workshop.slug}`);

  const scratchDesired = {
    ...desired.desiredFrom(workshop, origin, new Date()),
    generation: await generation.generationOf(workshop, origin),
  };
  const synced = await p.syncScratch(
    gateway,
    scratchDesired,
    `${p.SCRATCH_PREFIX}${runId}`,
  );
  say(
    `scratch sync: ${String(synced.applied)} writes, ${String(synced.dropped)} switch-offs of promotion codes on other coupons dropped`,
  );
  if (synced.refused.length > 0) {
    steps.push(
      p.step(
        'scratch-sync',
        { refused: [] },
        { refused: synced.refused.map((r) => r.reason) },
        'the plan reached for a real object; nothing was applied',
      ),
    );
    throw new Error(`refused: ${String(synced.refused[0]?.reason)}`);
  }
  const want = desired.tierOf(
    desired.desiredFrom(workshop, origin, new Date()),
    'standard',
  );
  if (want === undefined)
    throw new Error('no standard tier in the scratch file');
  const prices = await reader.listPrices({ lookupKey: want.price.lookupKey });
  scratch.priceIds.push(...prices.map((x) => x.id));
  const priceIds = new Set(prices.map((x) => x.id));
  const findLink = async () =>
    (await reader.listLinks()).find(
      (l) =>
        priceIds.has(l.priceId) &&
        l.metadata.workshop === workshop.stripeLookupKey,
    );
  const link = await findLink();
  if (link === undefined) throw new Error('the sync made no link');
  scratch.linkIds.push(link.id);
  steps.push(
    p.step(
      'scratch-sync',
      {
        active: true,
        limit: options.capacity,
        count: 0,
        amount: workshop.price,
        redirect: `${origin}/thanks/?session_id={CHECKOUT_SESSION_ID}`,
      },
      {
        active: link.active,
        limit: link.limit,
        count: link.count,
        amount: prices.find((x) => x.active)?.amount,
        redirect: link.redirectUrl,
      },
      `link ${link.id}; ${String(synced.dropped)} promotion-code switch-offs dropped (0 expected: a labelled real code is not planned), the Link switch skipped`,
    ),
  );

  const siteEnv = {
    ...env,
    APP_ENV: 'development',
    OFFLINE: 'false',
    STRIPE_SECRET_KEY: key,
    STRIPE_ACCOUNT_ID: pinned,
  };
  const astro = path.join(copy.dir, 'node_modules/astro/bin/astro.mjs');
  const built = await exec(
    process.execPath,
    [astro, 'build'],
    copy.dir,
    siteEnv,
  );
  if (built.status !== 0) {
    throw new Error(
      `the scratch build failed: ${guard.scrubKeys(built.output.slice(-400), key)}`,
    );
  }
  site = spawn(
    process.execPath,
    [
      astro,
      'preview',
      '--port',
      String(port),
      '--host',
      'localhost',
      '--ignore-lock',
    ],
    { cwd: copy.dir, env: siteEnv, stdio: 'ignore' },
  );
  await waitForSite(`${origin}/thanks/`, 120_000);
  browser = await chromium.launch();
  const first = await browser.newPage();
  await first.goto(origin);
  await first.screenshot({
    path: path.join(options.out, '1-page-before.png'),
    fullPage: false,
  });
  await first.close();

  const sessions = [];
  for (let i = 1; i <= options.capacity; i += 1) {
    const email = `capacity-proof-${runId}-${String(i)}@example.com`;
    /** @type {string[]} */
    const failures = [];
    try {
      await driveBrowser(browser, link.url, origin, 'success', email);
    } catch (error) {
      failures.push(`browser: ${message(error)}`);
    }
    const found = await findSession(stripe, link.id, email);
    if (found === undefined) failures.push('api: no session found');
    else {
      sessions.push(found.id);
      for (const line of check.checkSession(
        {
          outcome: 'paid',
          amount: want.price.amount,
          currency: want.price.currency,
          paymentLinkId: link.id,
          accountId: pinned,
        },
        check.parseSession(found, account.id),
      )) {
        failures.push(`api: ${line}`);
      }
    }
    buyers.push({ email, paid: failures.length === 0, failures });
    say(
      `buyer ${String(i)} of ${String(options.capacity)}: ${failures.length === 0 ? 'paid' : failures.join('; ')}`,
    );
  }
  steps.push(
    p.step(
      'buys',
      { paid: options.capacity, failures: [] },
      {
        paid: buyers.filter((b) => b.paid).length,
        failures: buyers.flatMap((b) => b.failures),
      },
    ),
  );

  const slug = workshop.slug;
  /** @type {import('../src/availability/types').Places} */
  let answer = { kind: 'unknown' };
  const answerDeadline = Date.now() + 90_000;
  for (let n = 0; Date.now() < answerDeadline; n += 1) {
    const res = await fetch(
      `${origin}/api/availability/${slug}?n=${String(n)}`,
    );
    answer = availabilityParse.parsePlaces(await res.json());
    if (answer.kind === 'known' && answer.soldOut) break;
    await sleep(2000);
  }
  steps.push(
    p.step(
      'places-sold-out',
      {
        kind: 'known',
        limit: options.capacity,
        count: options.capacity,
        left: 0,
        soldOut: true,
      },
      {
        kind: answer.kind,
        ...(answer.kind === 'known'
          ? {
              limit: answer.limit,
              count: answer.count,
              left: answer.left,
              soldOut: answer.soldOut,
            }
          : {}),
      },
      `GET /api/availability/${slug}`,
    ),
  );

  const view = await browser.newPage();
  let state = 'unread';
  let text = '';
  for (let n = 0; n < 6; n += 1) {
    await view.goto(origin);
    await view
      .locator('[data-testid="availability"][data-read="true"]')
      .waitFor({ state: 'attached', timeout: 10_000 })
      .catch(() => undefined);
    state =
      (await view
        .locator('[data-testid="availability"]')
        .getAttribute('data-state')) ?? 'missing';
    text = (
      await view
        .locator('[data-testid="availability"]')
        .innerText()
        .catch(() => '')
    ).trim();
    if (state === 'sold-out') break;
    await sleep(5000);
  }
  await view.screenshot({
    path: path.join(options.out, '2-page-sold-out.png'),
  });
  const buyHref = await view
    .locator('a[href*="buy.stripe.com"]')
    .first()
    .getAttribute('href')
    .catch(() => null);
  await view.close();
  steps.push(
    p.step(
      'page-sold-out',
      { state: 'sold-out', shows: true },
      { state, shows: /sold out/i.test(text) },
      `page text "${text.slice(0, 80)}", buy link ${buyHref === null ? 'absent' : 'present'}`,
    ),
  );

  const lagStart = Date.now();
  let closed = false;
  while (Date.now() - lagStart < 40_000) {
    closed = (await findLink())?.active === false;
    if (closed) break;
    await sleep(1000);
  }
  notes.push(
    `the link read active=false after ${String(Math.round((Date.now() - lagStart) / 100) / 10)} s: ${String(closed)}`,
  );
  const third = await browser.newContext();
  const door = await third.newPage();
  const thirdEmail = `capacity-proof-${runId}-extra@example.com`;
  await door.goto(link.url, { timeout: WAIT });
  await door
    .locator('input[name=cardNumber]')
    .or(door.getByText(/sold out|no longer accept/i))
    .first()
    .waitFor({ timeout: WAIT });
  let seen = '';
  const cardInputPresent =
    (await door.locator('input[name=cardNumber]').count()) > 0;
  let refusalSeen = false;
  if (cardInputPresent) {
    await fillCheckout(door, 'success', thirdEmail);
    refusalSeen = await door
      .getByText(REFUSAL_TEXT)
      .first()
      .waitFor({ timeout: WAIT })
      .then(() => true)
      .catch(() => false);
  }
  const termsSeen =
    (await door
      .getByText(TERMS_TEXT)
      .filter({ visible: true })
      .count()
      .catch(() => 0)) > 0;
  const how = p.thirdOutcome({
    cardInputPresent,
    thanksReached: door.url().includes('/thanks/'),
    refusalSeen,
    termsSeen,
  });
  seen = (
    await door
      .locator('body')
      .innerText()
      .catch(() => '')
  )
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
  await door.screenshot({
    path: path.join(options.out, '3-third-checkout.png'),
  });
  await third.close();
  let complete = [];
  let final;
  const settleEnd = Date.now() + 10_000;
  for (;;) {
    const after = await stripe.checkout.sessions.list({
      payment_link: link.id,
      limit: 100,
    });
    complete = after.data.filter((s) => s.status === 'complete');
    final = await findLink();
    if (
      complete.length > options.capacity ||
      (final?.count ?? 0) > options.capacity ||
      Date.now() >= settleEnd
    ) {
      break;
    }
    await sleep(2000);
  }
  steps.push(
    p.step(
      'third-checkout',
      {
        acceptable: true,
        completeSessions: options.capacity,
        thirdBought: false,
        count: options.capacity,
      },
      {
        acceptable: how === 'not-offered' || how === 'refused-at-submit',
        completeSessions: complete.length,
        thirdBought: complete.some(
          (s) => s.customer_details?.email === thirdEmail,
        ),
        count: final?.count,
      },
      `${how}: "${seen}"`,
    ),
  );
  notes.push(`third checkout: ${how}`);
} catch (error) {
  say(`capacity proof failed: ${message(error)}`);
  notes.push(`stopped: ${message(error)}`);
} finally {
  const p = proof;
  try {
    await browser?.close();
    if (site?.pid !== undefined) {
      try {
        process.kill(site.pid, 'SIGTERM');
      } catch {
        notes.push('the scratch site had already stopped');
      }
    }
    if (copy !== undefined) await removeCopy(copy.parent);
  } catch (error) {
    notes.push(`tidy-up: ${message(error)}`);
  }
  try {
    if (p !== undefined && gateway !== undefined && realIds !== undefined) {
      const archived = await p.archiveScratch(
        gateway,
        p.SCRATCH_PREFIX,
        realIds,
        scratch,
      );
      const count = (kind) =>
        archived.ops.filter((o) => o.kind === kind).length;
      steps.push(
        p.step(
          'cleanup',
          { activeScratch: [] },
          { activeScratch: archived.stillActive },
          `archived ${String(count('link'))} links, ${String(count('price'))} prices, ${String(count('product'))} products`,
        ),
      );
    }
  } catch (error) {
    say(`cleanup failed: ${message(error)}`);
    notes.push(`cleanup: ${message(error)}`);
  }
  try {
    if (
      p !== undefined &&
      gateway !== undefined &&
      realKey !== undefined &&
      before !== undefined
    ) {
      const afterSnapshot = await p.readReal(gateway, realKey);
      hashes.after = createHash('sha256')
        .update(p.canonical(afterSnapshot))
        .digest('hex');
      const same = p.sameSnapshot(before, afterSnapshot);
      steps.push(
        p.step(
          'real-after',
          { same: true, differences: [] },
          { same: same.same, differences: same.differences },
          hashes.after,
        ),
      );
    }
  } catch (error) {
    say(`final snapshot failed: ${message(error)}`);
    notes.push(`final snapshot: ${message(error)}`);
  }
  const result = p === undefined ? 'FAIL' : p.verdictOf(steps);
  const results = {
    runId,
    capacity: options.capacity,
    account: accountId,
    verdict: result,
    steps,
    scratch,
    buyers,
    realSnapshotHashes: hashes,
    realSnapshot: before ?? null,
    notes,
  };
  /** @type {typeof import('../src/env/guard')} */
  const guard = await server.ssrLoadModule('/src/env/guard.ts');
  writeFileSync(
    path.join(options.out, 'results.json'),
    `${guard.scrubKeys(JSON.stringify(results, null, 2), secret)}\n`,
  );
  for (const s of steps) {
    say(`${s.verdict}  ${s.id}  ${s.detail}`);
  }
  say(`capacity proof: ${result}`);
  process.exitCode = result === 'PASS' ? 0 : 1;
  await server.close();
}
