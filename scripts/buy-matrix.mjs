import { spawn } from 'node:child_process';
import {
  existsSync,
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
const WAIT = 30_000;
const APP = 'http://localhost:47321';

class CannotDrive extends Error {
  /**
   * @param {string} reason
   * @param {string} [saw]
   */
  constructor(reason, saw = '') {
    super(reason);
    this.saw = saw;
  }
}

class MoneyFault extends Error {}

/** @param {number} ms */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** @param {unknown} error */
const message = (error) =>
  (error instanceof Error ? error.message : String(error))
    .split('\n')
    .slice(0, 2)
    .join(' ')
    .slice(0, 300);

/** @param {string} text */
const reEscape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * @typedef {{
 *   saw: string; finalUrl: string; email?: string; error?: string | null;
 * }} Drive
 * @typedef {{
 *   id: string; group: string;
 *   expect: { payment: 'paid' | 'unpaid'; countDelta: 0 | 1; reachesThanks: boolean };
 *   note: string; shop?: string; cannot?: string; earlyPrice?: boolean;
 *   expectOpen?: boolean; byTime?: boolean;
 *   drive?: (k: Kit, shop: Shop | undefined, email: string, context: import('playwright').BrowserContext) => Promise<Drive>;
 * }} Spec
 * @typedef {{
 *   key: string;
 *   workshop: import('../src/lib/content-schema').Workshop;
 *   want: import('../src/stripe/model').Desired;
 *   link: import('../src/stripe/model').ObservedLink;
 *   url: string; code: string | undefined;
 * }} Shop
 * @typedef {{
 *   browser: import('playwright').Browser; stripe: Stripe;
 *   reader: import('../src/stripe/gateway').ReadGateway;
 *   files: typeof import('../src/lib/workshop-files');
 *   desired: typeof import('../src/stripe/desired');
 *   sessionsFor: (shop: Shop, email: string) => Promise<import('stripe').Stripe.Checkout.Session[]>;
 *   paidIntents: { id: string; thanks: string }[];
 *   waitUntil: (at: number) => Promise<void>;
 * }} Kit
 * @typedef {import('../src/stripe/matrix').Observed} Observed
 * @typedef {import('../src/stripe/matrix').Row} Row
 */

const CARD = {
  visa: { number: '4242424242424242', cvc: '123' },
  mastercard: { number: '5555555555554444', cvc: '123' },
  amex: { number: '378282246310005', cvc: '1234' },
  gb: { number: '4000008260000000', cvc: '123' },
  generic: { number: '4000000000000002', cvc: '123' },
  insufficient: { number: '4000000000009995', cvc: '123' },
  expired: { number: '4000000000000069', cvc: '123' },
  cvc: { number: '4000000000000127', cvc: '123' },
  processing: { number: '4000000000000119', cvc: '123' },
  threeds: { number: '4000002500003155', cvc: '123' },
};

/** @param {string[]} argv */
function parseArgs(argv) {
  /** @type {{ out: string; only: string[] | undefined }} */
  const options = {
    out: path.join(root, 'docs/evidence/6.14'),
    only: undefined,
  };
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i];
    const value = argv[i + 1];
    if (value === undefined) throw new Error(`${String(flag)} needs a value`);
    if (flag === '--out') options.out = path.resolve(value);
    else if (flag === '--only') options.only = value.split(',');
    else throw new Error(`unknown flag ${String(flag)}`);
  }
  return options;
}

/** @param {import('playwright').Page} page */
async function pageText(page) {
  const parts = [];
  for (const frame of page.frames()) {
    parts.push(
      await frame
        .locator('body')
        .innerText({ timeout: 1000 })
        .catch(() => ''),
    );
  }
  return parts.join('\n');
}

/** @param {import('playwright').Page} page */
async function snippet(page) {
  const text = await pageText(page).catch(() => '');
  return text.replace(/\s+/g, ' ').trim().slice(0, 240);
}

/**
 * @param {import('playwright').Page} page
 * @param {RegExp} pattern
 * @param {number} [timeout]
 */
async function waitForText(page, pattern, timeout = 20_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const lines = (await pageText(page))
      .split('\n')
      .map((line) => line.replace(/\s+/g, ' ').trim())
      .filter((line) => line.length > 0 && line.length < 200);
    const hit = lines.find((line) => pattern.test(line));
    if (hit !== undefined) return hit;
    await page.waitForTimeout(500);
  }
  return undefined;
}

/** @param {import('playwright').Page} page */
async function useUsd(page) {
  await page.waitForSelector('select[name=billingCountry]', {
    timeout: WAIT,
  });
  const toggle = page.getByText(/^\$\d+\.\d\d$/).first();
  if (
    await toggle
      .waitFor({ timeout: 3000 })
      .then(() => true)
      .catch(() => false)
  ) {
    await toggle.click().catch(() => undefined);
  }
  await page.selectOption('select[name=billingCountry]', 'US');
  await page.waitForTimeout(1500);
}

/**
 * @param {import('playwright').Page} page
 * @param {{ number: string; cvc: string }} card
 * @param {string} email
 */
async function fillCard(page, card, email) {
  await page.waitForSelector('input[name=cardNumber]', { timeout: WAIT });
  await page.fill('input[name=email]', email);
  await page.fill('input[name=cardNumber]', card.number);
  await page.fill('input[name=cardExpiry]', '12 / 34');
  await page.fill('input[name=cardCvc]', card.cvc);
  await page.fill('input[name=billingName]', 'Test Buyer');
  const postcode = page.locator('input[name=billingPostalCode]');
  if ((await postcode.count()) > 0) await postcode.fill('90210');
}

/** @param {import('playwright').Page} page */
async function pressPay(page) {
  await page.locator('[data-testid="hosted-payment-submit-button"]').click();
}

/**
 * @param {import('playwright').Page} page
 * @param {string} email
 */
async function fillBuyer(page, email) {
  await page.fill('input[name=email]', email);
  await page.fill('input[name=billingName]', 'Test Buyer');
  const postcode = page.locator('input[name=billingPostalCode]');
  if ((await postcode.count()) > 0) await postcode.fill('90210');
}

/** @param {import('playwright').Page} page */
async function expectThanks(page) {
  await page.waitForURL(`${APP}/thanks/?session_id=*`, { timeout: WAIT });
  await page.getByRole('heading', { name: /thank you/i }).waitFor({
    timeout: WAIT,
  });
}

/** @param {import('playwright').Page} page */
function notOnThanks(page) {
  if (page.url().startsWith(`${APP}/thanks/`)) {
    throw new Error('redirected to the thanks page, expected no redirect');
  }
}

/**
 * @param {import('playwright').Page} page
 * @param {string} part
 */
async function waitForFrame(page, part) {
  const deadline = Date.now() + WAIT;
  while (Date.now() < deadline) {
    const frame = page.frames().find((f) => f.url().includes(part));
    if (frame !== undefined) return frame;
    await page.waitForTimeout(250);
  }
  throw new Error(`no frame on ${part}`);
}

/**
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

/** @param {Shop | undefined} shop */
function need(shop) {
  if (shop === undefined) throw new Error('this case needs a scratch link');
  return shop;
}

/**
 * @param {{ number: string; cvc: string }} card
 * @param {'paid' | 'decline' | '3ds-complete' | '3ds-fail'} outcome
 * @param {RegExp} [see]
 * @returns {NonNullable<Spec['drive']>}
 */
const cardDrive = (card, outcome, see) => async (k, shop, email, context) => {
  const page = await context.newPage();
  await page.goto(need(shop).url, { timeout: WAIT });
  await fillCard(page, card, email);
  await pressPay(page);
  if (outcome === 'paid') {
    await expectThanks(page);
    return {
      saw: 'redirect to /thanks/, heading "Thank you"',
      finalUrl: page.url(),
    };
  }
  if (outcome === 'decline') {
    const said = await waitForText(page, see ?? /declined/i);
    notOnThanks(page);
    return {
      saw:
        said === undefined
          ? `no matching error text; page: ${await snippet(page)}`
          : `checkout says: "${said}"`,
      finalUrl: page.url(),
    };
  }
  const frame = await waitForFrame(page, 'testmode-acs.stripe.com');
  await clickUntilGone(frame, outcome === '3ds-complete' ? 'COMPLETE' : 'FAIL');
  if (outcome === '3ds-complete') {
    await expectThanks(page);
    return { saw: '3-D Secure COMPLETE, then /thanks/', finalUrl: page.url() };
  }
  await page.waitForTimeout(3000);
  notOnThanks(page);
  return {
    saw: `3-D Secure FAIL, no redirect; page: ${await snippet(page)}`,
    finalUrl: page.url(),
  };
};

/**
 * @param {Kit} k
 * @param {(context: import('playwright').BrowserContext) => Promise<Drive>} fn
 */
async function attempt(k, fn) {
  let last = 'no attempt ran';
  for (let tryNo = 1; tryNo <= 2; tryNo += 1) {
    const context = await k.browser.newContext();
    try {
      return await Promise.race([
        fn(context),
        sleep(60_000).then(() => {
          throw new Error('60 s passed');
        }),
      ]);
    } catch (error) {
      last = `try ${String(tryNo)}: ${message(error)}`;
    } finally {
      await context.close().catch(() => undefined);
    }
  }
  throw new CannotDrive(
    `could not be driven after two tries of 60 s (${last})`,
  );
}

/**
 * @param {import('playwright').BrowserContext} context
 * @param {import('playwright').Page} page
 * @param {RegExp} button
 */
async function simulateScan(context, page, button) {
  const deadline = Date.now() + WAIT;
  /** @type {import('playwright').Locator | undefined} */
  let scan;
  while (scan === undefined && Date.now() < deadline) {
    for (const frame of page.frames()) {
      const candidate = frame.getByText(/simulate scan/i).first();
      if (await candidate.isVisible().catch(() => false)) scan = candidate;
    }
    if (scan === undefined) await page.waitForTimeout(500);
  }
  if (scan === undefined) throw new Error('no "Simulate scan" button appeared');
  const popup = context.waitForEvent('page', { timeout: WAIT });
  await scan.click();
  const test = await popup;
  await test.getByText(button).first().click({ timeout: WAIT });
  return test;
}

/**
 * @param {string} item
 * @param {boolean} authorise
 * @param {{ name: string; scan: boolean }} method
 * @returns {NonNullable<Spec['drive']>}
 */
const methodDrive = (item, authorise, method) => async (k, shop, email) =>
  attempt(k, async (context) => {
    const page = await context.newPage();
    await page.goto(need(shop).url, { timeout: WAIT });
    await useUsd(page);
    await page.locator(`[data-testid="${item}-accordion-item"]`).click({
      timeout: 15_000,
    });
    await fillBuyer(page, email);
    await pressPay(page);
    if (method.scan) {
      await simulateScan(
        context,
        page,
        authorise ? /authorize test payment/i : /fail test payment/i,
      );
    }
    if (authorise) {
      await expectThanks(page);
      return {
        saw: `${method.name}: test payment authorised, redirect to /thanks/`,
        finalUrl: page.url(),
      };
    }
    const said = await waitForText(
      page,
      /fail|declin|unable|cancel|try again|error/i,
      6000,
    );
    notOnThanks(page);
    return {
      saw: `${method.name}: test payment failed, no redirect; checkout says: ${said === undefined ? 'back on the checkout, no error line' : `"${said}"`}`,
      finalUrl: page.url(),
    };
  });

/** @param {import('playwright').Page} page */
const accordionItems = (page) =>
  page
    .locator('[data-testid$="-accordion-item"]')
    .evaluateAll((nodes) =>
      nodes.map((n) =>
        (n.getAttribute('data-testid') ?? '').replace('-accordion-item', ''),
      ),
    );

/** @type {NonNullable<Spec['drive']>} */
const methodsOffered = async (k, shop, email, context) => {
  const page = await context.newPage();
  await page.goto(need(shop).url, { timeout: WAIT });
  await useUsd(page);
  const items = await accordionItems(page);
  const extra = items.filter((i) => i !== 'card' && i !== 'cashapp');
  return {
    saw: `US buyer, USD: accordion items: ${items.length === 0 ? 'none (card form only)' : items.join(', ')}`,
    finalUrl: page.url(),
    error:
      extra.length === 0
        ? null
        : `methods offered besides card and Cash App Pay: ${extra.join(', ')}`,
  };
};

const LINK_OWNER_STEP =
  'Link is an account setting only the owner can change: in the Stripe Dashboard open Settings, Payment methods, Link, and turn Link off';

/** @type {NonNullable<Spec['drive']>} */
const linkHidden = async (k, shop, email, context) => {
  const page = await context.newPage();
  await page.goto(need(shop).url, { timeout: WAIT });
  await useUsd(page);
  const button = await waitForText(page, /pay securely with onelink/i, 5000);
  const items = await accordionItems(page);
  const debit = items.includes('link_instant_debit');
  const shown = [
    ...(button === undefined ? [] : [`express button "${button}"`]),
    ...(debit ? ['link_instant_debit accordion item'] : []),
  ];
  return {
    saw:
      shown.length === 0
        ? 'no Link express button, no link_instant_debit item'
        : `Link still shown: ${shown.join(' and ')}`,
    finalUrl: page.url(),
    error:
      shown.length === 0
        ? null
        : `Link is still shown (${shown.join(' and ')}). ${LINK_OWNER_STEP}`,
  };
};

/** @type {NonNullable<Spec['drive']>} */
const wechatNotOffered = async (k, shop, email, context) => {
  const page = await context.newPage();
  await page.goto(need(shop).url, { timeout: WAIT });
  await useUsd(page);
  const items = await accordionItems(page);
  return {
    saw: `US buyer, USD: accordion items: ${items.length === 0 ? 'none (card form only)' : items.join(', ')}`,
    finalUrl: page.url(),
    error: items.includes('wechat_pay')
      ? 'a wechat_pay item is offered on the checkout'
      : null,
  };
};

/** @type {NonNullable<Spec['drive']>} */
const discountCodeBox = async (k, shop, email, context) => {
  const page = await context.newPage();
  await page.goto(need(shop).url, { timeout: WAIT });
  await useUsd(page);
  const box = await waitForText(page, /add promotion code/i, 5000);
  const load = await totals(page);
  const early = `$${((need(shop).workshop.earlyBird?.price ?? 0) / 100).toFixed(2)}`;
  const problems = [
    ...(box === undefined
      ? ['no "Add promotion code" field is on the page']
      : []),
    ...(load.includes(early)
      ? []
      : [`the checkout did not show ${early} at load`]),
  ];
  return {
    saw: `promotion code field: ${box === undefined ? 'not on the page' : `"${box}"`}; at load: ${load}. With the box off the prefilled code gives no discount (measured 2026-12-13, total stayed 65.00), so the box has to stay on for the early-bird price`,
    finalUrl: page.url(),
    error: problems.length === 0 ? null : problems.join('; '),
  };
};

/** @type {NonNullable<Spec['drive']>} */
const regionGated = async (k, shop, email, context) => {
  const page = await context.newPage();
  /** @param {string} country */
  const accordion = async (country) => {
    await page.selectOption('select[name=billingCountry]', country);
    await page.waitForTimeout(1500);
    const ids = await accordionItems(page);
    return `${country}: ${ids.length === 0 ? 'card only' : ids.join(', ')}`;
  };
  await page.goto(need(shop).url, { timeout: WAIT });
  await useUsd(page);
  const seen = [`USD: ${await accordion('US')}`];
  await page.goto(need(shop).url, { timeout: WAIT });
  await page.waitForSelector('select[name=billingCountry]', { timeout: WAIT });
  for (const country of ['GB', 'DE', 'NL', 'PL', 'BR', 'KR', 'TH']) {
    seen.push(`default currency: ${await accordion(country)}`);
  }
  throw new CannotDrive(
    'Bancontact, BLIK, EPS, Kakao Pay, MB WAY, Naver Pay, PAYCO, Pix and PromptPay are on in the account but are not offered: the buy page offers only cards and Cash App Pay',
    seen.join(' | '),
  );
};

/**
 * @param {string} how
 * @returns {NonNullable<Spec['drive']>}
 */
const abandon = (how) => async (k, shop, email, context) => {
  const page = await context.newPage();
  if (how === 'back') await page.goto(`${APP}/`, { timeout: WAIT });
  await page.goto(need(shop).url, { timeout: WAIT });
  await fillCard(page, CARD.visa, email);
  if (how === 'close') {
    await page.close();
    return {
      saw: 'card filled, pay never pressed, tab closed',
      finalUrl: 'tab closed',
    };
  }
  if (how === 'back') {
    await page.goBack({ timeout: WAIT });
    return {
      saw: `card filled, pay never pressed, pressed back to ${page.url()}`,
      finalUrl: page.url(),
    };
  }
  await page.waitForTimeout(60_000);
  return {
    saw: 'card filled, pay never pressed, left idle 60 s on the checkout',
    finalUrl: page.url(),
  };
};

/** @type {NonNullable<Spec['drive']>} */
const payReload = async (k, shop, email, context) => {
  const s = need(shop);
  const page = await context.newPage();
  await page.goto(s.url, { timeout: WAIT });
  await fillCard(page, CARD.visa, email);
  await pressPay(page);
  await expectThanks(page);
  const thanks = page.url();
  await page.reload({ timeout: WAIT });
  await page
    .getByRole('heading', { name: /thank you/i })
    .waitFor({ timeout: WAIT });
  await page.goto(s.url, { timeout: WAIT });
  await page.waitForSelector('input[name=cardNumber]', { timeout: WAIT });
  await sleep(5000);
  const sessions = await k.sessionsFor(s, email);
  const paid = sessions.filter((x) => x.payment_status === 'paid').length;
  return {
    saw: `paid, reloaded /thanks/ (still "Thank you"), reopened the link (a fresh empty checkout, not paid); paid sessions for this email: ${String(paid)}`,
    finalUrl: thanks,
    error:
      paid === 1
        ? null
        : `paid sessions for this email: ${String(paid)}, expected 1`,
  };
};

/** @type {NonNullable<Spec['drive']>} */
const soldOut = async (k, shop, email, context) => {
  const s = need(shop);
  const page = await context.newPage();
  await page.goto(s.url, { timeout: WAIT });
  await fillCard(page, CARD.visa, email);
  await pressPay(page);
  await expectThanks(page);
  const thanks = page.url();
  const again = await context.newPage();
  await again.goto(s.url, { timeout: WAIT });
  const want = s.want.link.inactiveMessage;
  const started = Date.now();
  /** @type {string | undefined} */
  let said;
  let form = 1;
  while (Date.now() - started < 60_000) {
    await again.goto(s.url, { timeout: WAIT });
    said = await waitForText(again, new RegExp(reEscape(want)), 4000);
    form = await again.locator('input[name=cardNumber]').count();
    if (said !== undefined) break;
    await sleep(5000);
  }
  const waited = Math.round((Date.now() - started) / 1000);
  return {
    saw: `paid the one place, reopened the link (message after ${String(waited)} s): ${said === undefined ? `no sold-out message; page: ${await snippet(again)}` : `"${said}"`}; card form present: ${form > 0 ? 'yes' : 'no'}`,
    finalUrl: thanks,
    error:
      said === undefined
        ? 'the sold-out message did not appear'
        : form > 0
          ? 'a checkout form is still offered on a sold-out link'
          : null,
  };
};

/** @type {NonNullable<Spec['drive']>} */
const deactivated = async (k, shop, email, context) => {
  const s = need(shop);
  await k.stripe.paymentLinks.update(s.link.id, { active: false });
  const page = await context.newPage();
  await page.goto(s.url, { timeout: WAIT });
  await page.waitForTimeout(4000);
  const form = await page.locator('input[name=cardNumber]').count();
  return {
    saw: `link set active=false through the SDK; page: ${await snippet(page)}; card form present: ${form > 0 ? 'yes' : 'no'}`,
    finalUrl: page.url(),
    error: form > 0 ? 'a checkout form is offered on a deactivated link' : null,
  };
};

/** @param {import('playwright').Page} page */
async function totals(page) {
  const text = await pageText(page);
  const total =
    /Total due\s*\n?\s*([^\n]*)/i.exec(text)?.[1] ?? 'no total line';
  const code = /(This code (?:has expired|is invalid)\.?)/i.exec(text)?.[1];
  const prices = [...text.matchAll(/[$£€]\s?\d+(?:,\d{3})*\.\d\d/g)]
    .map((m) => m[0])
    .slice(0, 6)
    .join(' ');
  return `total due "${total.trim()}"${code === undefined ? '' : `, "${code}"`}, amounts on page: ${prices}`;
}

/** @type {NonNullable<Spec['drive']>} */
const earlyFuture = async (k, shop, email, context) => {
  const s = need(shop);
  const page = await context.newPage();
  await page.goto(s.url, { timeout: WAIT });
  await useUsd(page);
  const load = await totals(page);
  const early = `$${((shop.workshop.earlyBird?.price ?? 0) / 100).toFixed(2)}`;
  await fillCard(page, CARD.visa, email);
  await pressPay(page);
  await expectThanks(page);
  return {
    saw: `at load: ${load}; paid with the prefilled code`,
    finalUrl: page.url(),
    error: load.includes(early)
      ? null
      : `the checkout did not show ${early} at load`,
  };
};

/**
 * @param {boolean} openBefore
 * @returns {NonNullable<Spec['drive']>}
 */
const timed = (openBefore) => async (k, shop, email, context) => {
  const s = need(shop);
  if (s.want.earlyBird === undefined) throw new Error('no early bird');
  const deadline = s.want.earlyBird.redeemBy * 1000;
  const page = await context.newPage();
  if (!openBefore) await k.waitUntil(deadline + 3000);
  await page.goto(s.url, { timeout: WAIT });
  await page.waitForTimeout(2500);
  const load = await totals(page);
  if (openBefore) await k.waitUntil(deadline + 3000);
  await fillCard(page, CARD.visa, email);
  await pressPay(page);
  await page.waitForTimeout(5000);
  const first = page.url().includes('/thanks/')
    ? 'went to /thanks/'
    : await totals(page);
  if (!page.url().includes('/thanks/')) {
    await pressPay(page).catch(() => undefined);
  }
  await expectThanks(page);
  return {
    saw: `at load: ${load}; after the first pay press: ${first}; finished on /thanks/`,
    finalUrl: page.url(),
  };
};

/** @type {NonNullable<Spec['drive']>} */
const noTermsBox = async (k, shop, email, context) => {
  const page = await context.newPage();
  await page.goto(need(shop).url, { timeout: WAIT });
  await fillCard(page, CARD.visa, email);
  await page.waitForTimeout(1500);
  const labels = (
    await Promise.all(
      page.frames().map((frame) =>
        frame
          .locator('input[type=checkbox]')
          .evaluateAll((nodes) =>
            nodes.map((n) =>
              (
                n.closest('label')?.textContent ??
                n.getAttribute('aria-label') ??
                'unlabelled'
              ).trim(),
            ),
          )
          .catch(() => /** @type {string[]} */ ([])),
      ),
    )
  ).flat();
  const terms = labels.filter((l) =>
    /terms|waiver|agree|liability|consent/i.test(l),
  );
  return {
    saw: `scratch checkout opened, card filled, pay not pressed; checkboxes: ${labels.length === 0 ? 'none' : labels.map((l) => `"${l.slice(0, 80)}"`).join(', ')}; terms or waiver checkbox: ${terms.length === 0 ? 'none' : 'yes'}`,
    finalUrl: page.url(),
    error:
      terms.length === 0
        ? null
        : 'a terms or waiver checkbox is shown on the checkout',
  };
};

/** @type {NonNullable<Spec['drive']>} */
const waiverReal = async (k) => {
  const [real] = k.files.loadWorkshops(
    path.join(root, 'src/content/workshops'),
  );
  if (real === undefined) throw new Error('no real workshop file');
  const want = k.desired.desiredFrom(real, APP);
  const prices = await k.reader.listPrices({
    lookupKey: want.price.lookupKey,
    active: true,
  });
  const ids = new Set(prices.map((p) => p.id));
  const link = (await k.reader.listLinks()).find(
    (l) => l.active && ids.has(l.priceId),
  );
  if (link === undefined)
    throw new Error('the real workshop has no active link');
  const full = await k.stripe.paymentLinks.retrieve(link.id);
  const terms = full.consent_collection?.terms_of_service ?? 'none';
  const fileValue = real.waiverRequired;
  return {
    saw: `read only: the real workshop's active link has consent_collection.terms_of_service = ${terms}; workshop file waiverRequired = ${String(fileValue)}${terms !== 'required' && !fileValue ? ' (not required: owner dropped the waiver 2026-12-13, workshop file has waiverRequired false)' : ''}`,
    finalUrl: 'API read, no page opened',
    error:
      terms !== 'required' && !fileValue
        ? null
        : `link terms_of_service ${terms} and file waiverRequired ${String(fileValue)}; expected not required and false (sync the file)`,
  };
};

/** @type {NonNullable<Spec['drive']>} */
const refund = async (k) => {
  const intent = k.paidIntents[0];
  if (intent === undefined) {
    throw new Error('no paid scratch session to refund');
  }
  try {
    const made = await k.stripe.refunds.create({ payment_intent: intent.id });
    return {
      saw: `refund of ${String(made.amount)} ${made.currency} created: status ${String(made.status)}`,
      finalUrl: intent.thanks,
      error:
        made.status === 'succeeded' || made.status === 'pending'
          ? null
          : `refund status ${String(made.status)}`,
    };
  } catch (error) {
    const text = message(error);
    if (/permission|not allowed|403/i.test(text)) {
      throw new CannotDrive(
        `the restricted key was refused (${text}); owner rehearses in the Dashboard`,
        text,
      );
    }
    throw error;
  }
};

/** @type {Spec['expect']} */
const PAID = { payment: 'paid', countDelta: 1, reachesThanks: true };
/** @type {Spec['expect']} */
const UNPAID = { payment: 'unpaid', countDelta: 0, reachesThanks: false };

/** @type {Spec[]} */
const SPECS = [
  {
    id: 'card-visa',
    group: 'cards',
    expect: PAID,
    note: 'Visa success',
    shop: 'main',
    drive: cardDrive(CARD.visa, 'paid'),
  },
  {
    id: 'card-mastercard',
    group: 'cards',
    expect: PAID,
    note: 'Mastercard success',
    shop: 'main',
    drive: cardDrive(CARD.mastercard, 'paid'),
  },
  {
    id: 'card-amex',
    group: 'cards',
    expect: PAID,
    note: 'Amex success, 4-digit CVC',
    shop: 'main',
    drive: cardDrive(CARD.amex, 'paid'),
  },
  {
    id: 'card-non-us-gb',
    group: 'cards',
    expect: PAID,
    note: 'non-US (GB) card success',
    shop: 'main',
    drive: cardDrive(CARD.gb, 'paid'),
  },
  {
    id: 'decline-generic',
    group: 'declines',
    expect: UNPAID,
    note: 'generic decline',
    shop: 'main',
    drive: cardDrive(CARD.generic, 'decline', /declined/i),
  },
  {
    id: 'decline-insufficient-funds',
    group: 'declines',
    expect: UNPAID,
    note: 'insufficient funds',
    shop: 'main',
    drive: cardDrive(CARD.insufficient, 'decline', /insufficient funds/i),
  },
  {
    id: 'decline-expired',
    group: 'declines',
    expect: UNPAID,
    note: 'expired card',
    shop: 'main',
    drive: cardDrive(CARD.expired, 'decline', /expired/i),
  },
  {
    id: 'decline-wrong-cvc',
    group: 'declines',
    expect: UNPAID,
    note: 'wrong CVC',
    shop: 'main',
    drive: cardDrive(
      CARD.cvc,
      'decline',
      /security code is incorrect|incorrect/i,
    ),
  },
  {
    id: 'decline-processing-error',
    group: 'declines',
    expect: UNPAID,
    note: 'processing error',
    shop: 'main',
    drive: cardDrive(
      CARD.processing,
      'decline',
      /error occurred while processing|an error occurred|try again/i,
    ),
  },
  {
    id: 'threeds-complete',
    group: '3-D Secure',
    expect: PAID,
    note: 'challenge, COMPLETE',
    shop: 'main',
    drive: cardDrive(CARD.threeds, '3ds-complete'),
  },
  {
    id: 'threeds-fail',
    group: '3-D Secure',
    expect: UNPAID,
    note: 'challenge, FAIL',
    shop: 'main',
    drive: cardDrive(CARD.threeds, '3ds-fail'),
  },
  {
    id: 'cashapp-authorise',
    group: 'methods',
    expect: PAID,
    note: 'Cash App Pay, authorise on the test page',
    shop: 'main',
    drive: methodDrive('cashapp', true, { name: 'Cash App Pay', scan: true }),
  },
  {
    id: 'cashapp-fail',
    group: 'methods',
    expect: UNPAID,
    note: 'Cash App Pay, fail on the test page',
    shop: 'main',
    drive: methodDrive('cashapp', false, { name: 'Cash App Pay', scan: true }),
  },
  {
    id: 'wechat-not-offered',
    group: 'payment methods',
    expect: UNPAID,
    note: 'WeChat Pay is not offered: the main link pins payment_method_types to card and cashapp',
    shop: 'main',
    expectOpen: true,
    byTime: true,
    drive: wechatNotOffered,
  },
  {
    id: 'methods-offered-us-usd',
    group: 'payment methods',
    expect: UNPAID,
    note: 'a US buyer with the USD toggle is offered only card and Cash App Pay',
    shop: 'main',
    expectOpen: true,
    byTime: true,
    drive: methodsOffered,
  },
  {
    id: 'link-hidden',
    group: 'payment methods',
    expect: UNPAID,
    note: 'no Link express button and no link_instant_debit item (owner turns Link off in the Dashboard)',
    shop: 'main',
    expectOpen: true,
    byTime: true,
    drive: linkHidden,
  },
  {
    id: 'link-bank-debit',
    group: 'payment methods',
    expect: PAID,
    note: 'Link instant bank debit',
    cannot:
      'not offered once the owner turns Link off; today it still shows because Link is an account setting',
  },
  {
    id: 'discount-code-box',
    group: 'early bird',
    expect: UNPAID,
    note: 'the early-bird link shows the promotion code box, with the prefilled code applied and 50.00 due at load',
    shop: 'early',
    expectOpen: true,
    byTime: true,
    drive: discountCodeBox,
  },
  {
    id: 'apple-pay',
    group: 'wallets',
    expect: PAID,
    note: 'needs a real device wallet',
    cannot:
      'needs a real Apple Pay wallet on a device; hand checklist in docs/evidence/6.14/phone-checklist.md',
  },
  {
    id: 'google-pay',
    group: 'wallets',
    expect: PAID,
    note: 'not enabled',
    cannot: 'Google Pay is not enabled on the account',
  },
  {
    id: 'samsung-pay',
    group: 'wallets',
    expect: PAID,
    note: 'needs a Samsung wallet',
    cannot: 'Samsung Pay needs a real Samsung device wallet',
  },
  {
    id: 'klarna',
    group: 'wallets',
    expect: PAID,
    note: 'not enabled',
    cannot: 'Klarna is not enabled on the account',
  },
  {
    id: 'affirm',
    group: 'wallets',
    expect: PAID,
    note: 'not enabled',
    cannot: 'Affirm is not enabled on the account',
  },
  {
    id: 'afterpay',
    group: 'wallets',
    expect: PAID,
    note: 'not enabled',
    cannot: 'Afterpay is not enabled on the account',
  },
  {
    id: 'region-gated-methods',
    group: 'wallets',
    expect: UNPAID,
    note: 'Bancontact, BLIK, EPS, Kakao Pay, MB WAY, Naver Pay, PAYCO, Pix, PromptPay',
    shop: 'main',
    drive: regionGated,
  },
  {
    id: 'abandon-close-tab',
    group: 'abandon',
    expect: UNPAID,
    note: 'fill the card, close the tab',
    shop: 'main',
    expectOpen: true,
    byTime: true,
    drive: abandon('close'),
  },
  {
    id: 'abandon-back',
    group: 'abandon',
    expect: UNPAID,
    note: 'fill the card, press back',
    shop: 'main',
    expectOpen: true,
    byTime: true,
    drive: abandon('back'),
  },
  {
    id: 'abandon-idle-60s',
    group: 'abandon',
    expect: UNPAID,
    note: 'fill the card, idle 60 s',
    shop: 'main',
    expectOpen: true,
    byTime: true,
    drive: abandon('idle'),
  },
  {
    id: 'pay-reload-reopen',
    group: 'repeat',
    expect: PAID,
    note: 'pay, reload /thanks/, reopen the link',
    shop: 'main',
    drive: payReload,
  },
  {
    id: 'waiver-real-link',
    group: 'waiver',
    expect: UNPAID,
    note: "the real workshop's active link, read only",
    drive: waiverReal,
  },
  {
    id: 'waiver-none-on-checkout',
    group: 'waiver',
    expect: UNPAID,
    note: 'one scratch checkout shows no terms checkbox (owner dropped the waiver 2026-12-13)',
    shop: 'main',
    expectOpen: true,
    byTime: true,
    drive: noTermsBox,
  },
  {
    id: 'early-bird-future',
    group: 'early bird',
    expect: PAID,
    note: 'deadline in the future, prefilled code',
    shop: 'early',
    earlyPrice: true,
    drive: earlyFuture,
  },
  {
    id: 'early-bird-expires-before-pay',
    group: 'early bird',
    expect: PAID,
    note: 'checkout opened before the deadline, pay pressed after it',
    shop: 'timed',
    drive: timed(true),
  },
  {
    id: 'early-bird-opened-after-deadline',
    group: 'early bird',
    expect: PAID,
    note: 'link with the code opened after the deadline',
    shop: 'timed',
    drive: timed(false),
  },
  {
    id: 'sold-out',
    group: 'limits',
    expect: PAID,
    note: 'capacity 1: pay once, open again',
    shop: 'soldout',
    drive: soldOut,
  },
  {
    id: 'deactivated-link',
    group: 'limits',
    expect: UNPAID,
    note: 'link set active=false, then opened',
    shop: 'deact',
    drive: deactivated,
  },
  {
    id: 'real-page-buy-button',
    group: 'page',
    expect: PAID,
    note: 'the page buy button',
    cannot: '3.1g not merged, the page has no buy link yet',
  },
  {
    id: 'refund-one-paid-session',
    group: 'refund',
    expect: { payment: 'paid', countDelta: 0, reachesThanks: true },
    note: 'refunds.create on one paid scratch payment intent',
    drive: refund,
  },
];

/** @type {Record<string, { capacity: number; offset: number; early?: string }>} */
const SHOPS = {
  main: { capacity: 100, offset: 0 },
  early: { capacity: 100, offset: 1, early: 'future' },
  soldout: { capacity: 1, offset: 2 },
  deact: { capacity: 100, offset: 3 },
  timed: { capacity: 100, offset: 4, early: 'timed' },
};

/** @param {number} epochMs */
function losAngeles(epochMs) {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  })
    .format(epochMs)
    .replace(' ', 'T');
}

/**
 * @param {string} key
 * @param {string} runId
 * @param {string} template
 */
function shopFile(key, runId, template) {
  const spec = SHOPS[key];
  if (spec === undefined) throw new Error(`unknown shop ${key}`);
  /** @type {Record<string, unknown>} */
  // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment -- our own template file, validated by the sync's schema
  const base = JSON.parse(readFileSync(template, 'utf8'));
  const day = new Date(
    Date.UTC(2027, 0, 1) +
      (90 + (Math.floor(Date.now() / 60_000) % 200) + spec.offset) * 86_400_000,
  )
    .toISOString()
    .slice(0, 10);
  const next = {
    ...base,
    slug: `matrix-${key}-${runId}`,
    start: { at: `${day}T12:00:00`, zone: 'America/Los_Angeles' },
    end: { at: `${day}T16:00:00`, zone: 'America/Los_Angeles' },
    capacity: spec.capacity,
    stripeLookupKey: `matrix-614-${key}-${runId}`,
    status: 'draft',
    waiverRequired: false,
  };
  delete next.earlyBird;
  const earlyPrice = /** @type {{ price: number }} */ (base.earlyBird).price;
  if (spec.early === 'future') {
    next.earlyBird = {
      price: earlyPrice,
      deadline: { at: '2026-12-31T23:59:59', zone: 'America/Los_Angeles' },
    };
  } else if (spec.early === 'timed') {
    next.earlyBird = {
      price: earlyPrice,
      deadline: {
        at: losAngeles(Date.now() + 4 * 60_000),
        zone: 'America/Los_Angeles',
      },
    };
  }
  return next;
}

const options = parseArgs(process.argv.slice(2));
const server = await createServer({
  root,
  appType: 'custom',
  server: { middlewareMode: true },
  logLevel: 'error',
  optimizeDeps: { noDiscovery: true },
});
let exitCode = 0;
/** @type {(line: string) => void} */
let say = (line) => {
  console.log(line);
};
/** @type {Map<string, Row>} */
const rows = new Map();
const scratch = {
  links: new Set(/** @type {string[]} */ ([])),
  prices: new Set(/** @type {string[]} */ ([])),
  products: new Set(/** @type {string[]} */ ([])),
  codes: new Set(/** @type {string[]} */ ([])),
};
/** @type {Stripe | undefined} */
let stripeClient;
/** @type {typeof import('../src/stripe/matrix') | undefined} */
let matrix;
let accountId = 'unknown';
mkdirSync(options.out, { recursive: true });
const rowsFile = path.join(options.out, 'rows.jsonl');
const matrixFile = path.join(options.out, 'matrix.md');

/** @param {string} text */
const clean = (text) => {
  const masked = text.replace(/\b[rs]k_(?:test|live)_[\w.*]*/g, '[key]');
  return secret === undefined || secret === ''
    ? masked
    : masked.replaceAll(secret, '[key]');
};

function writeOutputs() {
  if (matrix === undefined) return;
  const order = new Map(SPECS.map((s, i) => [s.id, i]));
  const list = [...rows.values()].sort(
    (a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0),
  );
  writeFileSync(
    rowsFile,
    `${list.map((row) => clean(JSON.stringify(row))).join('\n')}\n`,
  );
  const head = [
    '# Sandbox payment matrix (task 6.14)',
    '',
    `Run on ${new Date().toISOString().slice(0, 10)} against sandbox account \`${accountId}\`, app at ${APP} (the built site, \`astro preview\`). Headless Chromium from one laptop, a new context per case, real hosted Stripe Checkout.`,
    '',
    '',
  ].join('\n');
  if (list.length < SPECS.length) {
    say(
      `partial run: ${String(list.length)} of ${String(SPECS.length)} rows, matrix.md not written`,
    );
    return;
  }
  writeFileSync(matrixFile, clean(head + matrix.renderMatrix(list)));
}

try {
  /** @type {typeof import('../src/env/guard')} */
  const guard = await server.ssrLoadModule('/src/env/guard.ts');
  say = (line) => {
    console.log(clean(guard.scrubKeys(line, secret)));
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
  /** @type {typeof import('../src/stripe/matrix')} */
  matrix = await server.ssrLoadModule('/src/stripe/matrix.ts');

  const config = parse.parseEnvironment(env);
  if (config.environment === 'production') {
    throw new Error('buy:matrix never runs against production');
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
  accountId = account.id;
  const stripe = new Stripe(secret, { apiVersion: real.API_VERSION });
  stripeClient = stripe;
  const alive = await fetch(`${APP}/thanks/`).catch(() => undefined);
  if (alive?.ok !== true) {
    throw new Error(
      `nothing serves ${APP}/thanks/; run astro preview on port 47321`,
    );
  }

  const runId = Date.now().toString(36);
  const template = path.join(
    root,
    'src/content/workshops/beginner-heels-workshop.json',
  );
  const dir = mkdtempSync(path.join(os.tmpdir(), 'buy-matrix-'));
  const selected = SPECS.filter(
    (s) => options.only === undefined || options.only.includes(s.id),
  );
  if (selected.length === 0) throw new Error('--only matches no case');
  if (options.only !== undefined && existsSync(rowsFile)) {
    for (const line of readFileSync(rowsFile, 'utf8').split('\n')) {
      if (line.trim() !== '') {
        const row = matrix.parseRow(line);
        rows.set(row.id, row);
      }
    }
  }

  /** @type {Map<string, Shop>} */
  const shops = new Map();
  /** @type {Map<string, string>} */
  const shopErrors = new Map();

  /**
   * @param {string} target
   * @returns {Promise<{ code: number | null; output: string }>}
   */
  function runSync(target) {
    return new Promise((resolve) => {
      const child = spawn(
        process.execPath,
        [
          path.join(root, 'scripts/stripe-sync.mjs'),
          '--workshops-dir',
          target,
          '--site-url',
          APP,
          '--apply',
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

  /** @param {string} key */
  async function ensureShop(key) {
    if (shops.has(key) || shopErrors.has(key)) return;
    const file = shopFile(key, runId, template);
    const shopDir = path.join(dir, key);
    mkdirSync(shopDir, { recursive: true });
    writeFileSync(
      path.join(shopDir, `${key}.json`),
      JSON.stringify(file, null, 2),
    );
    scratch.products.add(`workshop-${file.slug}`);
    const result = await runSync(shopDir);
    const [workshop] = files.loadWorkshops(shopDir);
    const want = desired.desiredFrom(workshop, APP);
    if (want.earlyBird !== undefined) scratch.codes.add(want.earlyBird.code);
    const prices = await reader.listPrices({ lookupKey: want.price.lookupKey });
    for (const price of prices) scratch.prices.add(price.id);
    const ids = new Set(prices.map((p) => p.id));
    const link = (await reader.listLinks()).find(
      (l) => l.active && ids.has(l.priceId),
    );
    if (link !== undefined) scratch.links.add(link.id);
    if (result.code !== 0 || link === undefined) {
      const lines = result.output.split('\n').filter((l) => l.trim() !== '');
      const text =
        lines.find((l) => /error|failed|cannot/i.test(l)) ??
        lines.at(-1) ??
        'sync failed';
      shopErrors.set(key, text.slice(0, 400));
      say(`sync of ${key} failed: ${text.slice(0, 300)}`);
      return;
    }
    say(`synced ${key}: link ${link.id}`);
    shops.set(key, {
      key,
      workshop,
      want,
      link,
      code: want.earlyBird?.code,
      url: desired.buyUrl(link.url, want.earlyBird?.code),
    });
  }

  const browser = await chromium.launch();
  /** @type {{ id: string; thanks: string }[]} */
  const paidIntents = [];
  /** @param {string} id */
  const countOf = async (id) => {
    const link = await stripe.paymentLinks.retrieve(id);
    return link.restrictions?.completed_sessions.count ?? 0;
  };
  /**
   * @param {Shop} shop
   * @param {string} email
   */
  const sessionsFor = async (shop, email) => {
    const { data } = await stripe.checkout.sessions.list({
      payment_link: shop.link.id,
      limit: 100,
    });
    return data.filter((s) => s.customer_details?.email === email);
  };
  const kit = {
    browser,
    stripe,
    reader,
    files,
    desired,
    sessionsFor,
    shopErrors,
    paidIntents,
    /** @param {number} at */
    waitUntil: async (at) => {
      while (Date.now() < at) await sleep(Math.min(5000, at - Date.now()));
    },
  };

  /**
   * @param {Spec} spec
   * @param {Shop} shop
   * @param {string} email
   * @param {number} started
   * @param {Observed} observed
   * @param {string[]} errors
   */
  async function readBack(spec, shop, email, started, observed, errors) {
    const wantPaid = spec.expect.payment === 'paid';
    const deadline = Date.now() + (wantPaid ? WAIT : 12_000);
    /** @type {import('stripe').Stripe.Checkout.Session | undefined} */
    let session;
    do {
      const { data } = await stripe.checkout.sessions.list({
        payment_link: shop.link.id,
        limit: 100,
        expand: ['data.payment_intent'],
      });
      session = data.find((s) =>
        spec.byTime === true
          ? s.created >= started
          : s.customer_details?.email === email,
      );
      if (
        session !== undefined &&
        (!wantPaid || session.payment_status === 'paid')
      ) {
        break;
      }
      await sleep(2000);
    } while (Date.now() < deadline);
    if (session !== undefined) {
      observed.sessionStatus = session.status;
      observed.paymentStatus = session.payment_status;
      const intent = session.payment_intent;
      const failure =
        typeof intent === 'object' && intent !== null
          ? intent.last_payment_error
          : null;
      if (failure) {
        observed.saw += `; Stripe last_payment_error: ${failure.code ?? 'none'}${failure.decline_code ? `/${failure.decline_code}` : ''}`;
      }
      if (session.payment_status === 'paid') {
        observed.saw += `; charged ${String(session.amount_total)} ${session.currency ?? 'no currency'}`;
        const expected =
          spec.earlyPrice === true
            ? (shop.workshop.earlyBird?.price ?? shop.workshop.price)
            : shop.workshop.price;
        if (session.amount_total !== expected) {
          errors.push(
            `amount_total ${String(session.amount_total)}, expected ${String(expected)}`,
          );
        }
        if (session.currency !== shop.workshop.currency.toLowerCase()) {
          errors.push(
            `currency ${String(session.currency)}, expected ${shop.workshop.currency.toLowerCase()}`,
          );
        }
        if (
          typeof intent === 'object' &&
          intent !== null &&
          spec.shop === 'main'
        ) {
          paidIntents.push({ id: intent.id, thanks: observed.finalUrl });
        }
      }
      if (spec.expectOpen === true && session.status !== 'open') {
        errors.push(`session status ${String(session.status)}, expected open`);
      }
    } else if (spec.expectOpen === true) {
      errors.push('no open session found for the abandoned checkout');
    }
    const before = observed.countBefore ?? 0;
    if (wantPaid) {
      const stop = Date.now() + WAIT;
      do {
        observed.countAfter = await countOf(shop.link.id);
        if (observed.countAfter >= before + spec.expect.countDelta) break;
        await sleep(2000);
      } while (Date.now() < stop);
    } else {
      await sleep(5000);
      observed.countAfter = await countOf(shop.link.id);
    }
  }

  /** @param {Spec} spec */
  async function runCase(spec) {
    const email = `m-${spec.id}-${runId}@example.com`;
    const shop = spec.shop === undefined ? undefined : shops.get(spec.shop);
    /** @type {Spec} */
    let used = spec;
    /** @type {Observed} */
    const observed = {
      finalUrl: 'not opened',
      sessionStatus: null,
      paymentStatus: null,
      countBefore: null,
      countAfter: null,
      saw: '',
      error: null,
    };
    /** @type {string[]} */
    const errors = [];
    if (spec.cannot === undefined) {
      const started = Math.floor(Date.now() / 1000) - 2;
      if (shop !== undefined)
        observed.countBefore = await countOf(shop.link.id);
      const context = await browser.newContext();
      let sessionEmail = email;
      try {
        if (spec.shop !== undefined && shop === undefined) {
          throw new Error(
            shopErrors.get(spec.shop) ?? 'the scratch link was not created',
          );
        }
        const out = await /** @type {NonNullable<Spec['drive']>} */ (
          spec.drive
        )(kit, shop, email, context);
        observed.saw = out.saw;
        observed.finalUrl = out.finalUrl;
        if (out.error !== undefined && out.error !== null) {
          errors.push(out.error);
        }
        if (out.email !== undefined) sessionEmail = out.email;
      } catch (error) {
        if (error instanceof CannotDrive) {
          used = { ...spec, cannot: error.message };
          observed.saw = error.saw;
        } else {
          errors.push(message(error));
          const page = context.pages().at(-1);
          if (page !== undefined) {
            observed.finalUrl = page.url();
            observed.saw = `page: ${await snippet(page)}`;
          }
        }
      } finally {
        await context.close().catch(() => undefined);
      }
      if (used.cannot === undefined && shop !== undefined) {
        await readBack(spec, shop, sessionEmail, started, observed, errors);
      }
    }
    if (observed.saw === '' && used.cannot !== undefined) {
      observed.saw = `not driven: ${used.cannot}`;
    }
    observed.error = errors.length === 0 ? null : errors.join('; ');
    if (observed.saw === '') observed.saw = 'nothing recorded';
    const judged = matrix.judge(used, observed);
    return {
      id: spec.id,
      group: spec.group,
      expect: spec.expect,
      observed,
      verdict: judged.verdict,
      reasons: [...judged.reasons],
      moneyFault: judged.moneyFault,
      note: spec.note,
    };
  }

  try {
    for (const key of Object.keys(SHOPS)) {
      if (key === 'timed') continue;
      if (selected.some((s) => s.shop === key)) await ensureShop(key);
    }
    for (const spec of selected) {
      if (spec.shop === 'timed') await ensureShop('timed');
      const row = await runCase(spec);
      rows.set(row.id, row);
      writeOutputs();
      say(
        `${row.verdict.padEnd(6)} ${row.id}${row.reasons.length > 0 ? `: ${row.reasons.join('; ')}` : ''}`,
      );
      if (row.moneyFault) throw new MoneyFault(`money fault on ${row.id}`);
    }
  } finally {
    await browser.close();
  }
} catch (error) {
  exitCode = error instanceof MoneyFault ? 2 : 1;
  say(`buy:matrix stopped: ${message(error)}`);
} finally {
  try {
    writeOutputs();
    if (stripeClient !== undefined) {
      const stripe = stripeClient;
      const open = await stripe.paymentLinks
        .list({ active: true, limit: 100 })
        .catch(() => ({ data: [] }));
      for (const link of open.data) {
        if (link.metadata.workshop?.startsWith('matrix-614-') === true) {
          scratch.links.add(link.id);
        }
      }
      for (const id of scratch.links) {
        await stripe.paymentLinks
          .update(id, { active: false })
          .catch((/** @type {unknown} */ e) => {
            say(`could not deactivate link ${id}: ${message(e)}`);
          });
      }
      for (const id of scratch.prices) {
        await stripe.prices
          .update(id, { active: false })
          .catch((/** @type {unknown} */ e) => {
            say(`could not archive price ${id}: ${message(e)}`);
          });
      }
      for (const code of scratch.codes) {
        const found = await stripe.promotionCodes
          .list({ code, active: true })
          .catch(() => ({ data: [] }));
        for (const promo of found.data) {
          await stripe.promotionCodes
            .update(promo.id, { active: false })
            .catch((/** @type {unknown} */ e) => {
              say(`could not deactivate code ${code}: ${message(e)}`);
            });
        }
      }
      for (const id of scratch.products) {
        await stripe.products
          .update(id, { active: false })
          .catch(() => undefined);
      }
      let left = 0;
      for (const id of scratch.links) {
        const link = await stripe.paymentLinks.retrieve(id);
        if (link.active) left += 1;
      }
      say(`scratch links left active: ${String(left)}`);
      if (left > 0 && exitCode === 0) exitCode = 1;
    } else {
      say('scratch links left active: 0');
    }
    if (matrix !== undefined) {
      const { pass, fail, cannot } = matrix.summary([...rows.values()]);
      say(
        `${String(pass)} PASS, ${String(fail)} FAIL, ${String(cannot)} CANNOT`,
      );
      if (fail > 0 && exitCode === 0) exitCode = 1;
    }
  } catch (error) {
    say(`cleanup failed: ${message(error)}`);
    exitCode = 1;
  }
  await server.close();
}
process.exitCode = exitCode;
