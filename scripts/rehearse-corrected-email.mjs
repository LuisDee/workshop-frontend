/**
 * Rehearses a corrected email against the BUILT Worker: buy with a wrong
 * address, change it on the Stripe customer, then read the door list and the
 * message that arrives. STRIPE_SECRET_KEY comes from the environment only.
 *
 *   npm run rehearse:corrected-email -- [--standin] [--dashboard] [--keep] [--out <dir>]
 */
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { SignJWT, exportJWK, generateKeyPair } from 'jose';
import {
  Miniflare,
  Response as WorkerResponse,
  convertV4MiniflareOptions,
  fetch as workerFetch,
} from 'miniflare';
import { chromium } from 'playwright';
import Stripe from 'stripe';
import { createServer } from 'vite';
import { WAIT, fillCheckout } from './lib/checkout-driver.mjs';
import { startMailpit } from './lib/mailpit.mjs';
import { exec, makeCopy, removeCopy } from './lib/scratch-copy.mjs';
import { statementsOf } from './lib/sql-statements.mjs';
import { startStripeStandin } from './lib/stripe-standin.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const given = process.env.STRIPE_SECRET_KEY;
const appEnv = process.env.APP_ENV;
// No child process (build, browser, Mailpit) gets the key.
delete process.env.STRIPE_SECRET_KEY;

const { values: flags } = parseArgs({
  options: {
    standin: { type: 'boolean', default: false },
    dashboard: { type: 'boolean', default: false },
    keep: { type: 'boolean', default: false },
    out: { type: 'string' },
  },
});

const secret =
  given === undefined || given === ''
    ? flags.standin
      ? `sk_test_${randomBytes(16).toString('hex')}`
      : ''
    : given;

const runId = `${Date.now().toString(36)}${randomBytes(3).toString('hex')}`;
const label = `rehearsal-${runId}`;
const metadata = { workshop: label, rehearsal: runId };
const wrong = `wrong-${runId}@example.com`;
const right = `right-${runId}@example.com`;
const webhookSecret = `whsec_${randomBytes(24).toString('hex')}`;
const TEAM = 'https://rehearsal.invalid';
const ORGANISER = 'organiser@example.com';
const audience = randomBytes(16).toString('hex');
const since = Math.floor(Date.now() / 1000) - 600;
const out = flags.out === undefined ? undefined : path.resolve(flags.out);

/** @type {string[]} */
const printed = [];
/** @type {(line: string) => string} */
let clean = (line) =>
  secret === '' ? line : line.replaceAll(secret, '[the key]');
/** @param {string} line */
const say = (line) => {
  const safe = clean(line);
  printed.push(safe);
  console.log(safe);
};

/** What the Worker or the stand-in was refused, with how often. */
const refusals = new Map();
/** @param {string} line */
const refused = (line) => {
  refusals.set(line, Number(refusals.get(line) ?? 0) + 1);
};
/** @type {string[]} */
const workerLog = [];

/** Set from inside the steps and the signal handlers. */
const run = { failed: false, interrupted: false };
const stopIfInterrupted = () => {
  if (run.interrupted) throw new Error('interrupted');
};

class Skip extends Error {}

/** @param {unknown} error */
const messageOf = (error) =>
  (error instanceof Error ? error.message : String(error))
    .split('\n')
    .slice(0, 40)
    .join('\n');

/**
 * @param {string} name
 * @param {() => Promise<string>} body returns what was seen
 */
async function step(name, body) {
  try {
    stopIfInterrupted();
    say(`PASS ${name}: ${await body()}`);
  } catch (error) {
    if (error instanceof Skip) {
      say(`SKIP ${name}: ${error.message}`);
      return;
    }
    run.failed = true;
    say(`FAIL ${name}: ${messageOf(error)}`);
    throw error;
  }
}

/**
 * @param {unknown} ok
 * @param {string} seen
 * @returns {asserts ok}
 */
function check(ok, seen) {
  if (!ok) throw new Error(seen);
}

/**
 * @template T
 * @param {string} what
 * @param {() => Promise<T | undefined>} probe
 * @param {number} [ms]
 * @returns {Promise<T>}
 */
async function until(what, probe, ms = 60_000) {
  const deadline = Date.now() + ms;
  for (;;) {
    stopIfInterrupted();
    const found = await probe();
    if (found !== undefined) return found;
    check(Date.now() < deadline, `gave up waiting for ${what}`);
    await sleep(2000);
  }
}

/** Run last in, first out, after the Stripe objects are put away. */
/** @type {(() => Promise<unknown>)[]} */
const closers = [];
/** @type {{ product?: string; price?: string; link?: string; customer?: string }} */
const made = {};
/** @type {Stripe | undefined} */
let stripe;

/**
 * A restricted key may read customers only. With --dashboard a person makes the
 * edit, so the rehearsal goes on without writing them.
 * @param {unknown} error
 */
const mayNotWriteCustomers = (error) =>
  flags.dashboard && error instanceof Stripe.errors.StripePermissionError;

async function putAway() {
  const client = stripe;
  if (client === undefined || made.product === undefined) return;
  /** @type {string[]} */
  const done = [];
  /** @param {string} what @param {() => Promise<unknown>} call */
  const attempt = async (what, call) => {
    try {
      await call();
      done.push(what);
    } catch (error) {
      run.failed = true;
      say(`FAIL cleanup, ${what} is still there: ${messageOf(error)}`);
    }
  };
  const { product, price, link } = made;
  const customers = new Set(made.customer === undefined ? [] : [made.customer]);
  if (link !== undefined) {
    // A payment that went through before its step failed left a customer too.
    try {
      const { data } = await client.checkout.sessions.list({
        payment_link: link,
        limit: 10,
      });
      for (const { customer } of data) {
        if (typeof customer === 'string') customers.add(customer);
      }
    } catch (error) {
      run.failed = true;
      say(
        `FAIL cleanup, a customer of ${link} may be left: ${messageOf(error)}`,
      );
    }
    await attempt(`payment link ${link} active=false`, () =>
      client.paymentLinks.update(link, { active: false }),
    );
  }
  if (price !== undefined) {
    await attempt(`price ${price} active=false`, () =>
      client.prices.update(price, { active: false }),
    );
  }
  await attempt(`product ${product} active=false`, () =>
    client.products.update(product, { active: false }),
  );
  for (const customer of customers) {
    if (flags.keep) done.push(`customer ${customer} kept (--keep)`);
    else {
      try {
        await client.customers.del(customer);
        done.push(`customer ${customer} deleted`);
      } catch (error) {
        if (!mayNotWriteCustomers(error)) run.failed = true;
        done.push(
          `customer ${customer} NOT deleted, delete it by hand: ${messageOf(error)}`,
        );
      }
    }
  }
  say(`cleanup: ${done.join('; ')}`);
  say(
    `cleanup: checkout sessions and payment intents cannot be archived; they carry rehearsal=${runId}`,
  );
}

/** The scratch copy, with this run's own lookup key, built without the key. */
async function build() {
  const { parent, dir } = await makeCopy(root, 'rehearse-');
  closers.push(() => removeCopy(parent));
  for (const name of await readdir(dir)) {
    if (/^(\.env|\.dev\.vars)(?!\.example$)/.test(name)) {
      await rm(path.join(dir, name), { force: true });
    }
  }
  const content = path.join(dir, 'src/content/workshops');
  const files = (await readdir(content)).filter((name) =>
    name.endsWith('.json'),
  );
  const [file] = files;
  check(files.length === 1 && file !== undefined, 'expected one workshop file');
  /** @type {unknown} */
  const read = JSON.parse(await readFile(path.join(content, file), 'utf8'));
  const workshop =
    /** @type {{ price: number; currency: string; stripeLookupKey: string }} */ (
      read
    );
  workshop.stripeLookupKey = label;
  await writeFile(path.join(content, file), JSON.stringify(workshop, null, 2));
  const built = await exec('npm', ['run', 'build'], dir, {
    APP_ENV: 'development',
    OFFLINE: 'true',
  });
  check(built.status === 0, `astro build failed\n${built.output.slice(-3000)}`);
  return {
    workshop,
    dist: path.join(dir, '.cloudflare/output/v1/workers/default'),
  };
}

/**
 * @param {object} input
 * @param {string} input.dist
 * @param {string} input.accountId
 * @param {string} input.mailpit
 * @param {string | undefined} input.standin
 */
async function startWorker({ dist, accountId, mailpit, standin }) {
  /** @type {unknown} */
  const read = JSON.parse(
    await readFile(path.join(dist, 'worker.config.json'), 'utf8'),
  );
  const config =
    /** @type {{ compatibilityDate: string; assets: { notFoundHandling: string; runWorkerFirst: string[] }; env: { RECONCILE_CRON: { value: string } } }} */ (
      read
    );
  const bundle = path.join(dist, 'bundle');
  const modules = (await readdir(bundle, { recursive: true }))
    .filter((name) => name.endsWith('.mjs'))
    .sort((a, b) => Number(b === 'entry.mjs') - Number(a === 'entry.mjs'))
    .map((name) => ({
      type: /** @type {const} */ ('ESModule'),
      path: path.join(bundle, name),
    }));

  const { privateKey, publicKey } = await generateKeyPair('RS256', {
    extractable: true,
  });
  const jwk = { ...(await exportJWK(publicKey)), kid: runId, alg: 'RS256' };
  const reconcileCron = config.env.RECONCILE_CRON.value;

  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules,
      modulesRoot: bundle,
      compatibilityDate: config.compatibilityDate,
      d1Databases: { DB: label },
      kvNamespaces: { SESSION: label },
      assets: {
        directory: path.join(dist, 'assets'),
        binding: 'ASSETS',
        run_worker_first: config.assets.runWorkerFirst,
        routerConfig: { has_user_worker: true },
        assetConfig: { not_found_handling: config.assets.notFoundHandling },
      },
      bindings: {
        STRIPE_SECRET_KEY: secret,
        STRIPE_ACCOUNT_ID: accountId,
        STRIPE_WEBHOOK_SECRET: webhookSecret,
        APP_ENV: 'development',
        RECONCILE_CRON: reconcileCron,
        EMAIL_MODE: 'catcher',
        MAILPIT_URL: mailpit,
        EMAIL_FROM: 'rehearsal@example.com',
        ACCESS_TEAM_DOMAIN: TEAM,
        ACCESS_AUDIENCE: audience,
        ACCESS_ALLOWED_EMAILS: ORGANISER,
      },
      handleStructuredLogs: ({ message }) => {
        workerLog.push(message);
      },
      outboundService: async (request) => {
        const url = new URL(request.url);
        if (url.origin === new URL(mailpit).origin) return workerFetch(request);
        if (url.href === `${TEAM}/cdn-cgi/access/certs`) {
          return WorkerResponse.json({ keys: [jwk] });
        }
        if (url.hostname === 'api.stripe.com' && request.method === 'GET') {
          return workerFetch(
            standin === undefined
              ? url.href
              : `${standin}${url.pathname}${url.search}`,
            {
              headers: {
                ...Object.fromEntries(request.headers),
                'accept-encoding': 'identity',
              },
            },
          );
        }
        refused(`the Worker's ${request.method} ${url.origin}${url.pathname}`);
        return new WorkerResponse('refused by the rehearsal', { status: 403 });
      },
    }),
  );
  closers.push(() => mf.dispose());

  const db = await mf.getD1Database('DB');
  const migrations = path.join(root, 'migrations');
  for (const name of (await readdir(migrations)).sort()) {
    if (!name.endsWith('.sql')) continue;
    const sql = await readFile(path.join(migrations, name), 'utf8');
    for (const statement of statementsOf(sql)) {
      await db.prepare(statement).run();
    }
  }

  /** @param {string} sql @param {string} [value] */
  const count = async (sql, value) => {
    const statement = db.prepare(sql);
    const bound = value === undefined ? statement : statement.bind(value);
    return Number(await bound.first('n'));
  };
  /** @param {string} cron */
  const fire = async (cron) => (await mf.getWorker()).scheduled({ cron });

  /** One reconciliation run. */
  const poll = async () => {
    const { outcome } = await fire(reconcileCron);
    check(
      outcome === 'ok',
      `the reconcile cron ended ${outcome}\n${workerLog.slice(-10).join('\n')}`,
    );
  };

  return {
    count,
    poll,
    /**
     * A run inserts at most 20 rows and a sandbox holds other payments.
     * @param {string} what
     * @param {() => Promise<number>} rows
     */
    async pollUntil(what, rows) {
      for (let attempt = 1; attempt <= 30; attempt += 1) {
        stopIfInterrupted();
        await poll();
        if ((await rows()) > 0) return attempt;
        await sleep(2000);
      }
      throw new Error(`${what} is not in the record after 30 reconcile runs`);
    },
    /**
     * The email cron until it has nothing left to do: one run takes 25 sends.
     * The same cron also runs the cut-off sync, whose failure here is fine.
     */
    async drain() {
      const logged = () =>
        count(
          'SELECT (SELECT COUNT(*) FROM email_log) + (SELECT COUNT(*) FROM correction_log) AS n',
        );
      let before = await logged();
      for (let sent = 0; sent < 100; sent += 1) {
        stopIfInterrupted();
        await fire('* * * * *');
        const after = await logged();
        if (after === before) return;
        before = after;
      }
      throw new Error('the email cron still had work after 100 runs');
    },
    async doorList() {
      const token = await new SignJWT({ email: ORGANISER })
        .setProtectedHeader({ alg: 'RS256', kid: runId })
        .setIssuer(TEAM)
        .setAudience(audience)
        .setExpirationTime('5m')
        .sign(privateKey);
      const response = await mf.dispatchFetch(
        'http://localhost/admin/door-list',
        { headers: { 'Cf-Access-Jwt-Assertion': token } },
      );
      const html = await response.text();
      check(
        response.status === 200,
        `the door list answered ${String(response.status)}`,
      );
      return html;
    },
    /** @param {string} payload @param {string} signature */
    async deliver(payload, signature) {
      const response = await mf.dispatchFetch(
        'http://localhost/api/stripe/webhook',
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'stripe-signature': signature,
          },
          body: payload,
        },
      );
      return { status: response.status, body: await response.text() };
    },
  };
}

/** A cell of the door list holding exactly this address. */
const lists = (/** @type {string} */ html, /** @type {string} */ address) =>
  html.toLowerCase().includes(`>${address.toLowerCase()}<`);

/** @param {string} mailpit */
async function inbox(mailpit) {
  const response = await fetch(`${mailpit}/api/v1/messages?limit=200`);
  /** @type {unknown} */
  const body = await response.json();
  const { messages } =
    /** @type {{ messages: { ID: string; To: { Address: string }[] }[] }} */ (
      body
    );
  return messages.map((message) => ({
    id: message.ID,
    to: message.To.map((to) => to.Address),
  }));
}

/** @param {{ to: string[] }[]} box @param {string} address */
const sentTo = (box, address) =>
  box.filter((message) => message.to.includes(address)).length;

/** @param {Stripe.Event} event */
const changedFields = (event) =>
  Object.keys(event.data.previous_attributes ?? {});

/** @param {Stripe.Event} event */
const customerOf = (event) =>
  /** @type {Stripe.Customer} */ (event.data.object);

async function rehearse() {
  const vite = await createServer({
    root,
    configFile: false,
    envDir: false,
    appType: 'custom',
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    logLevel: 'error',
    optimizeDeps: { noDiscovery: true },
  });
  /** @type {typeof import('../src/env/guard')} */
  let guard;
  /** @type {typeof import('../src/stripe/real')} */
  let real;
  try {
    guard = /** @type {typeof import('../src/env/guard')} */ (
      await vite.ssrLoadModule('/src/env/guard.ts')
    );
    real = /** @type {typeof import('../src/stripe/real')} */ (
      await vite.ssrLoadModule('/src/stripe/real.ts')
    );
  } finally {
    await vite.close();
  }
  clean = (line) => guard.scrubKeys(line, secret);

  const accountId = String(guard.PINNED_ACCOUNTS.development);
  /** @type {Awaited<ReturnType<typeof startStripeStandin>> | undefined} */
  let standin;
  await step('step 1 refuse all but a sandbox test key', async () => {
    check(
      secret !== '',
      'STRIPE_SECRET_KEY is not set; this script reads the environment, never a .env file',
    );
    check(
      /^(sk|rk)_test_/.test(secret),
      'STRIPE_SECRET_KEY does not start with sk_test_ or rk_test_',
    );
    check(appEnv !== 'production', 'APP_ENV is production');
    if (flags.standin) {
      standin = await startStripeStandin({ accountId, log: refused });
      const { stop } = standin;
      closers.push(stop);
    }
    stripe = real.createStripeClient(secret, standin?.host);
    const account = await stripe.accounts.retrieve(null);
    check(
      account.id === accountId,
      `the key belongs to ${account.id}, not the pinned sandbox account ${accountId}`,
    );
    return `a test key of ${accountId}${standin === undefined ? '' : ' (the stand-in, not Stripe)'}`;
  });
  const client = /** @type {Stripe} */ (/** @type {unknown} */ (stripe));

  /** @type {Awaited<ReturnType<typeof build>> | undefined} */
  let built;
  /** @type {Awaited<ReturnType<typeof startMailpit>> | undefined} */
  let mail;
  /** @type {Awaited<ReturnType<typeof startWorker>> | undefined} */
  let running;
  /** @type {import('playwright').Browser | undefined} */
  let chrome;
  await step('setup', async () => {
    built = await build();
    mail = await startMailpit();
    closers.push(mail.stop);
    running = await startWorker({
      dist: built.dist,
      accountId,
      mailpit: mail.url,
      standin: standin?.url,
    });
    const browser = await chromium.launch({
      handleSIGINT: false,
      handleSIGTERM: false,
      handleSIGHUP: false,
    });
    closers.push(() => browser.close());
    chrome = browser;
    return `the built Worker is running with lookup key ${label}, a fresh D1 and Mailpit`;
  });
  check(built && mail && running && chrome, 'setup did not finish');
  const { workshop } = built;
  const worker = running;
  const mailpit = mail.url;
  const browser = chrome;

  // Miniflare, Playwright and the scratch copy each exit the process on a
  // signal, which would leave the Stripe objects behind. Note it instead.
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.removeAllListeners(signal);
    process.on(signal, () => {
      run.interrupted = true;
    });
  }

  let url = '';
  await step('step 2 create a product, price and payment link', async () => {
    const product = await client.products.create({
      name: `Corrected email rehearsal ${runId}`,
      metadata,
    });
    made.product = product.id;
    const price = await client.prices.create({
      product: product.id,
      unit_amount: workshop.price,
      currency: workshop.currency.toLowerCase(),
      metadata,
    });
    made.price = price.id;
    const link = await client.paymentLinks.create({
      line_items: [{ price: price.id, quantity: 1 }],
      metadata,
      payment_intent_data: { metadata },
      customer_creation: 'always',
      payment_method_types: ['card'],
    });
    made.link = link.id;
    url = link.url;
    return `${product.id}, ${price.id}, ${link.id}`;
  });

  let customerId = '';
  let sessionId = '';
  await step('step 3 pay through the link with a wrong address', async () => {
    const context = await browser.newContext();
    try {
      const page = await context.newPage();
      await page.goto(url, { timeout: WAIT });
      await fillCheckout(page, 'success', wrong);
      const session = await until('a paid checkout session', async () => {
        const { data } = await client.checkout.sessions.list({
          payment_link: String(made.link),
          limit: 10,
        });
        return data.find(
          (one) =>
            one.payment_status === 'paid' &&
            one.customer_details?.email === wrong,
        );
      });
      sessionId = session.id;
      check(
        typeof session.customer === 'string',
        `session ${session.id} has no customer`,
      );
      customerId = session.customer;
    } finally {
      await context.close();
    }
    made.customer = customerId;
    const paid = `${wrong} paid: session ${sessionId}, customer ${customerId}`;
    try {
      await client.customers.update(customerId, {
        metadata: { rehearsal: runId },
      });
    } catch (error) {
      if (!mayNotWriteCustomers(error)) throw error;
      return `${paid} (not labelled: the key cannot write customers)`;
    }
    return paid;
  });

  await step('step 4 confirmation to the wrong address', async () => {
    const runs = await worker.pollUntil('the booking', () =>
      worker.count(
        "SELECT COUNT(*) AS n FROM payment_events WHERE kind = 'payment' AND session_id = ?1",
        sessionId,
      ),
    );
    await worker.drain();
    const box = await inbox(mailpit);
    const seen = `after ${String(runs)} reconcile run(s), ${String(box.length)} message(s) in Mailpit, ${String(sentTo(box, wrong))} to ${wrong}`;
    check(box.length === 1 && sentTo(box, wrong) === 1, seen);
    return seen;
  });

  /** This customer's `customer.updated` events, newest first. */
  const edits = async () => {
    try {
      /** @type {Stripe.Event[]} */
      const found = [];
      for await (const event of client.events.list({
        type: 'customer.updated',
        created: { gte: since },
        limit: 100,
      })) {
        if (customerOf(event).id === customerId) found.push(event);
      }
      return found;
    } catch (error) {
      if (error instanceof Stripe.errors.StripePermissionError) {
        throw new Error('the key cannot list events (it needs Events read)', {
          cause: error,
        });
      }
      throw error;
    }
  };
  /**
   * @param {string} what
   * @param {(event: Stripe.Event) => boolean} matches
   * @param {number} [ms]
   */
  const editEvent = (what, matches, ms) =>
    until(what, async () => (await edits()).find(matches), ms);

  /** @param {Stripe.CustomerUpdateParams} change */
  const editByApi = async (change) => {
    try {
      await client.customers.update(customerId, change);
    } catch (error) {
      if (mayNotWriteCustomers(error)) {
        throw new Skip('the key cannot write customers');
      }
      throw error;
    }
  };

  let corrected = right;
  await step('step 5 change the email on the customer', async () => {
    if (!flags.dashboard) {
      await client.customers.update(customerId, { email: right });
      return `changed to ${right} by the API`;
    }
    say(
      `now open https://dashboard.stripe.com/test/customers/${customerId} and change the email to ${right} (waiting up to 15 minutes)`,
    );
    if (standin !== undefined) {
      say(
        `the stand-in's dashboard: curl -sS -X POST ${standin.url}/dashboard/customers/${customerId} --data-urlencode email=${right}`,
      );
    }
    const event = await editEvent(
      'the edit in the Dashboard',
      (one) =>
        changedFields(one).includes('email') &&
        (customerOf(one).email ?? wrong).toLowerCase() !== wrong,
      15 * 60 * 1000,
    );
    corrected = String(customerOf(event).email);
    return `a person changed it to ${corrected}`;
  });

  /** @type {Stripe.Event | undefined} */
  let edit;
  await step('step 6 read the edit back from Stripe', async () => {
    edit = await editEvent(
      'a customer.updated event with the old email',
      (one) =>
        changedFields(one).includes('email') &&
        customerOf(one).email === corrected,
    );
    return `${edit.id} customer.updated, previous_attributes: ${JSON.stringify(edit.data.previous_attributes)}`;
  });
  check(edit, 'no event');
  const event = edit;

  /** @param {string} id */
  const recorded = (id) =>
    worker.pollUntil(`the edit ${id}`, () =>
      worker.count(
        'SELECT COUNT(*) AS n FROM email_changes WHERE event_id = ?1',
        id,
      ),
    );
  // The corrected confirmation goes to the lower-cased address.
  const target = () => corrected.toLowerCase();
  const stillTwo = async () => {
    await worker.drain();
    const box = await inbox(mailpit);
    const seen = `${String(box.length)} message(s) in all, ${String(sentTo(box, target()))} to ${target()}`;
    check(box.length === 2 && sentTo(box, target()) === 1, seen);
    return seen;
  };

  await step('step 7 one corrected confirmation and door list', async () => {
    await recorded(event.id);
    await worker.drain();
    const box = await inbox(mailpit);
    const html = await worker.doorList();
    const message = box.find((one) => one.to.includes(target()));
    if (out !== undefined) {
      await writeFile(path.join(out, 'door-list.html'), clean(html));
      if (message !== undefined) {
        const response = await fetch(`${mailpit}/api/v1/message/${message.id}`);
        /** @type {unknown} */
        const body = await response.json();
        const { Subject, Text } =
          /** @type {{ Subject: string; Text: string }} */ (body);
        await writeFile(
          path.join(out, 'message.txt'),
          clean(`To: ${message.to.join(', ')}\nSubject: ${Subject}\n\n${Text}`),
        );
      }
    }
    const seen = `${String(sentTo(box, target()))} message(s) to ${target()}, ${String(box.length)} in all; door list shows new address: ${String(lists(html, corrected))}, old address: ${String(lists(html, wrong))}`;
    check(
      sentTo(box, target()) === 1 &&
        box.length === 2 &&
        lists(html, corrected) &&
        !lists(html, wrong),
      seen,
    );
    return seen;
  });

  await step('step 8 the same event by signed webhook', async () => {
    const payload = JSON.stringify(event);
    const signature = await client.webhooks.generateTestHeaderStringAsync({
      payload,
      secret: webhookSecret,
    });
    const answer = await worker.deliver(payload, signature);
    check(
      answer.status === 200,
      `the webhook answered ${String(answer.status)} "${answer.body}"`,
    );
    await worker.poll();
    return `the webhook answered 200 "${answer.body}"; ${await stillTwo()}`;
  });

  await step('step 9 a name edit sends nothing', async () => {
    const name = `Rehearsal ${runId}`;
    await editByApi({ name });
    const renamed = await editEvent(
      'the event of the name edit',
      (one) =>
        changedFields(one).includes('name') && customerOf(one).name === name,
    );
    await worker.poll();
    return `${renamed.id} changed ${changedFields(renamed).join(', ')}; ${await stillTwo()}`;
  });

  await step('step 10 back to the first address sends nothing', async () => {
    await editByApi({ email: wrong });
    const back = await editEvent(
      'the event of the edit back',
      (one) =>
        changedFields(one).includes('email') && customerOf(one).email === wrong,
    );
    await recorded(back.id);
    const seen = await stillTwo();
    const html = await worker.doorList();
    const shows = `door list shows first address: ${String(lists(html, wrong))}, corrected: ${String(lists(html, corrected))}`;
    check(lists(html, wrong) && !lists(html, corrected), shows);
    return `${seen}; ${shows}`;
  });
}

try {
  if (out !== undefined) await mkdir(out, { recursive: true });
  say(`rehearsal ${runId}${flags.standin ? ' against the stand-in' : ''}`);
  await rehearse();
} catch (error) {
  // A step has already printed its own failure.
  if (!run.failed) say(`FAIL: ${messageOf(error)}`);
  run.failed = true;
} finally {
  await putAway();
  for (const close of closers.reverse()) {
    try {
      await close();
    } catch (error) {
      run.failed = true;
      say(`FAIL cleanup: ${messageOf(error)}`);
    }
  }
  for (const [line, times] of refusals) {
    say(`note: refused or unknown, ${String(times)} time(s): ${String(line)}`);
  }
  say(run.failed || run.interrupted ? 'result: FAIL' : 'result: PASS');
  if (out !== undefined) {
    await writeFile(path.join(out, 'run.txt'), `${printed.join('\n')}\n`);
  }
  process.exitCode = run.interrupted ? 130 : run.failed ? 1 : 0;
}
