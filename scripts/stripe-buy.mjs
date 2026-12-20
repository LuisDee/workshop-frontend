import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import Stripe from 'stripe';
import { createServer, loadEnv } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = loadEnv('development', root, '');
const secret = env.STRIPE_SECRET_KEY;
const WAIT = 30_000;

/** @type {Record<string, { number: string; outcome: 'paid' | 'unpaid' }>} */
const CARDS = {
  success: { number: '4242424242424242', outcome: 'paid' },
  decline: { number: '4000000000000002', outcome: 'unpaid' },
  threeds: { number: '4000002500003155', outcome: 'paid' },
  'threeds-fail': { number: '4000002500003155', outcome: 'unpaid' },
};

/** @param {string[]} argv */
function parseArgs(argv) {
  /** @type {{ workshopsDir: string; workshop: string | undefined; runs: number; out: string | undefined; cards: string[] }} */
  const options = {
    workshopsDir: path.join(root, 'src/content/workshops'),
    workshop: undefined,
    runs: 1,
    out: undefined,
    cards: ['success', 'decline', 'threeds', 'threeds-fail'],
  };
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i];
    const value = argv[i + 1];
    if (value === undefined) throw new Error(`${String(flag)} needs a value`);
    if (flag === '--workshops-dir') options.workshopsDir = path.resolve(value);
    else if (flag === '--workshop') options.workshop = value;
    else if (flag === '--runs') options.runs = Number.parseInt(value, 10);
    else if (flag === '--out') options.out = path.resolve(value);
    else if (flag === '--cards') options.cards = value.split(',');
    else throw new Error(`unknown flag ${String(flag)}`);
  }
  if (!Number.isInteger(options.runs) || options.runs < 1) {
    throw new Error('--runs needs a whole number of 1 or more');
  }
  for (const card of options.cards) {
    if (!(card in CARDS)) throw new Error(`unknown card ${card}`);
  }
  return options;
}

/**
 * @param {import('playwright').Page} page
 * @param {string} card
 * @param {string} email
 */
async function fillCheckout(page, card, email) {
  await page.waitForSelector('input[name=cardNumber]', { timeout: WAIT });
  await page.fill('input[name=email]', email);
  await page.fill('input[name=cardNumber]', CARDS[card].number);
  await page.fill('input[name=cardExpiry]', '12 / 34');
  await page.fill('input[name=cardCvc]', '123');
  await page.fill('input[name=billingName]', 'Test Buyer');
  const fullName = page.locator('#individualName');
  if ((await fullName.count()) > 0) await fullName.fill('Test Buyer');
  const postcode = page.locator('input[name=billingPostalCode]');
  if ((await postcode.count()) > 0) await postcode.fill('90210');
  await page.locator('[data-testid="hosted-payment-submit-button"]').click();
}

/**
 * @param {import('playwright').Page} page
 * @param {string} origin
 */
async function expectThanks(page, origin) {
  await page.waitForURL(`${origin}/thanks/?session_id=*`, { timeout: WAIT });
  await page
    .getByRole('heading', { name: /thank you/i })
    .waitFor({ timeout: WAIT });
}

/**
 * @param {import('playwright').Page} page
 * @param {string} origin
 */
function expectNoRedirect(page, origin) {
  if (page.url().startsWith(`${origin}/thanks/`)) {
    throw new Error('redirected to the thanks page, expected no redirect');
  }
}

/**
 * @param {import('playwright').Browser} browser
 * @param {string} linkUrl
 * @param {string} origin
 * @param {string} card
 * @param {string} email
 */
async function driveBrowser(browser, linkUrl, origin, card, email) {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.goto(linkUrl, { timeout: WAIT });
    await fillCheckout(page, card, email);
    if (card === 'success') {
      await expectThanks(page, origin);
    } else if (card === 'decline') {
      await page
        .getByText(/declined/i)
        .first()
        .waitFor({ timeout: WAIT });
      expectNoRedirect(page, origin);
    } else {
      const frame = await waitForChallengeFrame(page);
      const button = card === 'threeds' ? 'COMPLETE' : 'FAIL';
      await clickUntilGone(frame, button);
      if (card === 'threeds') {
        await expectThanks(page, origin);
      } else {
        await page.waitForTimeout(3000);
        expectNoRedirect(page, origin);
      }
    }
  } finally {
    await context.close();
  }
}

/**
 * The test challenge ignores a click made before its page has settled, and it
 * gives no ready signal. Click again every two seconds until the frame is gone.
 * @param {import('playwright').Frame} frame
 * @param {string} name
 */
async function clickUntilGone(frame, name) {
  const deadline = Date.now() + WAIT;
  while (Date.now() < deadline) {
    if (frame.isDetached()) return;
    await frame
      .getByRole('button', { name })
      .click({ timeout: 2000 })
      .catch(() => undefined);
    await frame.page().waitForTimeout(2000);
  }
  if (!frame.isDetached()) {
    throw new Error(`the ${name} button did not close the challenge`);
  }
}

/** @param {import('playwright').Page} page */
async function waitForChallengeFrame(page) {
  const deadline = Date.now() + WAIT;
  while (Date.now() < deadline) {
    const frame = page
      .frames()
      .find((candidate) => candidate.url().includes('testmode-acs.stripe.com'));
    if (frame !== undefined) return frame;
    await page.waitForTimeout(250);
  }
  throw new Error('the 3-D Secure challenge frame did not appear');
}

/**
 * @param {Stripe} stripe
 * @param {string} linkId
 * @param {string} email
 */
async function findSession(stripe, linkId, email) {
  const deadline = Date.now() + WAIT;
  do {
    const { data } = await stripe.checkout.sessions.list({
      payment_link: linkId,
      limit: 100,
    });
    const found = data.find(
      (session) => session.customer_details?.email === email,
    );
    if (found !== undefined) return found;
    await new Promise((resolve) => setTimeout(resolve, 2000));
  } while (Date.now() < deadline);
  return undefined;
}

const argv = process.argv.slice(2);
const server = await createServer({
  root,
  appType: 'custom',
  server: { middlewareMode: true },
  logLevel: 'error',
  optimizeDeps: { noDiscovery: true },
});
let failedRuns = 0;
let totalRuns = 0;
let fatal = false;
/** @type {(line: string) => void} */
let say = (line) => {
  console.log(line);
};
try {
  /** @type {typeof import('../src/env/guard')} */
  const guard = await server.ssrLoadModule('/src/env/guard.ts');
  say = (line) => {
    console.log(guard.scrubKeys(line, secret));
  };
  /** @type {typeof import('../src/env/parse')} */
  const parse = await server.ssrLoadModule('/src/env/parse.ts');
  /** @type {typeof import('../src/lib/workshop-files')} */
  const files = await server.ssrLoadModule('/src/lib/workshop-files.ts');
  /** @type {typeof import('../src/stripe/real')} */
  const real = await server.ssrLoadModule('/src/stripe/real.ts');
  /** @type {typeof import('../src/stripe/desired')} */
  const desired = await server.ssrLoadModule('/src/stripe/desired.ts');
  /** @type {typeof import('../src/stripe/gateway')} */
  const gateway = await server.ssrLoadModule('/src/stripe/gateway.ts');
  /** @type {typeof import('../src/stripe/buy-check')} */
  const check = await server.ssrLoadModule('/src/stripe/buy-check.ts');

  const options = parseArgs(argv);
  const config = parse.parseEnvironment(env);
  if (config.environment === 'production') {
    throw new Error('stripe:buy never runs against production');
  }
  const verdict = guard.checkEnvironment({ ...config, offline: true });
  if (!verdict.ok) throw new Error(verdict.message);
  if (secret === undefined || secret === '') {
    throw new Error('STRIPE_SECRET_KEY is missing');
  }
  const reader = gateway.readOnly(real.createRealGateway(secret));
  const account = await reader.account();
  const pinned = guard.PINNED_ACCOUNTS[config.environment];
  if (pinned === undefined || account.id !== pinned) {
    throw new Error(`the key belongs to ${account.id}, not the pinned account`);
  }
  const stripe = new Stripe(secret, { apiVersion: real.API_VERSION });

  const all = files.loadWorkshops(options.workshopsDir);
  const workshops =
    options.workshop === undefined
      ? all
      : all.filter((workshop) => workshop.slug === options.workshop);
  if (workshops.length === 0) throw new Error('no workshop matches');
  if (options.workshop === undefined && workshops.length > 1) {
    throw new Error('several workshops found, choose one with --workshop');
  }

  if (options.out !== undefined) {
    mkdirSync(options.out, { recursive: true });
    writeFileSync(path.join(options.out, 'results.jsonl'), '');
  }
  const browser = await chromium.launch();
  try {
    for (const workshop of workshops) {
      const wanted = desired.desiredFrom(
        workshop,
        'http://localhost:4321',
        new Date(),
      );
      const want = desired.tierOf(wanted, 'standard');
      if (want === undefined) {
        throw new Error(`no standard tier for ${workshop.slug}`);
      }
      const prices = await reader.listPrices({
        lookupKey: want.price.lookupKey,
        active: true,
      });
      const priceIds = new Set(prices.map((price) => price.id));
      const link = (await reader.listLinks()).find(
        (candidate) =>
          candidate.active &&
          priceIds.has(candidate.priceId) &&
          desired.roleOfLink(candidate) !== 'test',
      );
      if (link === undefined) {
        throw new Error(`no active payment link for ${workshop.slug}`);
      }
      if (link.redirectUrl === null) {
        throw new Error(`the link for ${workshop.slug} has no redirect url`);
      }
      const origin = new URL(link.redirectUrl).origin;
      const alive = await fetch(`${origin}/thanks/`).catch(() => undefined);
      if (alive?.ok !== true) {
        throw new Error(
          `nothing serves ${origin}/thanks/; start the site there first`,
        );
      }

      for (let run = 1; run <= options.runs; run += 1) {
        for (const card of options.cards) {
          totalRuns += 1;
          const started = Date.now();
          const email = `buy-${card}-${String(run)}-${String(Date.now())}@example.com`;
          const failures = [];
          try {
            await driveBrowser(browser, link.url, origin, card, email);
          } catch (error) {
            failures.push(
              `browser: ${(error instanceof Error ? error.message : String(error)).split('\n').slice(0, 1).join('')}`,
            );
          }
          try {
            const raw = await findSession(stripe, link.id, email);
            if (raw === undefined) {
              failures.push('api: no session found for this run');
            } else {
              const observed = check.parseSession(raw, account.id);
              for (const line of check.checkSession(
                {
                  outcome: CARDS[card].outcome,
                  amount: want.price.amount,
                  currency: want.price.currency,
                  paymentLinkId: link.id,
                  accountId: pinned,
                },
                observed,
              )) {
                failures.push(`api: ${line}`);
              }
            }
          } catch (error) {
            failures.push(
              `api: ${error instanceof Error ? error.message : String(error)}`,
            );
          }
          if (failures.length > 0) failedRuns += 1;
          const line = JSON.stringify({
            run,
            card,
            ok: failures.length === 0,
            failures,
            seconds: Math.round((Date.now() - started) / 100) / 10,
          });
          say(line);
          if (options.out !== undefined) {
            appendFileSync(
              path.join(options.out, 'results.jsonl'),
              `${guard.scrubKeys(line, secret)}\n`,
            );
          }
        }
      }
    }
  } finally {
    await browser.close();
  }
  say(`${String(failedRuns)} of ${String(totalRuns)} runs failed`);
} catch (error) {
  fatal = true;
  say(
    `stripe:buy failed: ${error instanceof Error ? error.message : String(error)}`,
  );
} finally {
  await server.close();
}
process.exitCode = fatal || failedRuns > 0 ? 1 : 0;
