import {
  CARD,
  WAIT,
  fillBuyer,
  fillFreeBuyer,
  linkNotOffered,
  pageText,
  pressPay,
  promotionBox,
  useUsd,
  waitForText,
} from '../checkout-drive.mjs';
import { row } from './output.mjs';

/**
 * @typedef {object} Lib
 * @property {typeof import('../../../src/record/derive').ledgerView} ledgerView
 * @property {typeof import('../../../src/record/derive').placesTaken} placesTaken
 * @property {typeof import('../../../src/record/derive').bookingNumber} bookingNumber
 * @property {typeof import('../../../src/record/derive').isTestBooking} isTestBooking
 * @property {typeof import('../../../src/record/d1-ledger').parseStoredRows} parseStoredRows
 * @property {typeof import('../../../src/admin/door-list').buildDoorList} buildDoorList
 * @property {typeof import('../../../src/lib/sale-state').saleStateOf} saleStateOf
 * @property {typeof import('../../../src/lib/price').priceAt} priceAt
 * @property {typeof import('../../../src/lib/price').formatPrice} formatPrice
 * @property {typeof import('../../../src/lib/workshop-when').workshopWhen} workshopWhen
 * @property {typeof import('../../../src/stripe/desired').testCouponId} testCouponId
 * @property {typeof import('../../../src/email/render').confirmationSubject} confirmationSubject
 */

/**
 * @typedef {object} State
 * @property {{ sessionId: string; email: string; amount: number; tier: string }} [paid]
 * @property {string} [buyStartedAt]
 * @property {number | undefined} [bookingNumber]
 * @property {{ sessionId: string; takenBefore: number }} [refunded] set by the refund step
 */

/**
 * @typedef {object} Ctx
 * @property {string} site
 * @property {string} runId
 * @property {(name: string) => boolean} has
 * @property {(name: string) => string} get
 * @property {(text: string) => string} redact
 * @property {(secret: string) => void} hide
 * @property {import('../../../src/lib/content-schema').Workshop} workshop
 * @property {Lib} lib
 * @property {() => Date} now
 * @property {(ms: number) => Promise<void>} sleep
 * @property {typeof fetch} fetch
 * @property {(kind: 'chromium' | 'webkit', phone: boolean) => Promise<import('playwright').BrowserContext>} launch
 * @property {() => import('stripe').default} stripe
 * @property {{ selectRows(): Promise<unknown[]> }} reader
 * @property {(sessionId: string) => Promise<unknown[]>} outbox read-only rows of email_outbox joined to email_log for one session
 * @property {(page: import('playwright').Page, name: string, options?: { mask?: import('playwright').Locator[] }) => Promise<string>} shot
 * @property {(file: string, text: string) => string} save
 * @property {State} state
 */

/** @typedef {{ id: string; to: string[]; subject: string; created_at: string; last_event: string }} Mail */

const DOLLARS = /\$\d+\.\d\d/;
const WAIT_ROW_MS = 120_000;
const EVERY_MS = 5000;
const INSTAGRAM = '@sandbox_run_test';
const BUYER_NAME = 'Test Buyer';

/**
 * @template T
 * @param {Ctx} ctx
 * @param {() => Promise<T | undefined>} look
 * @param {number} [timeout]
 * @returns {Promise<T | undefined>}
 */
async function until(ctx, look, timeout = WAIT_ROW_MS) {
  const deadline = ctx.now().getTime() + timeout;
  for (;;) {
    const found = await look();
    if (found !== undefined) return found;
    if (ctx.now().getTime() >= deadline) return undefined;
    await ctx.sleep(EVERY_MS);
  }
}

/** @param {Ctx} ctx */
async function recordRows(ctx) {
  return ctx.lib.parseStoredRows(await ctx.reader.selectRows());
}

/** @param {Ctx} ctx */
function scopeOf(ctx) {
  return { linkIds: [], workshop: ctx.workshop.stripeLookupKey };
}

/**
 * @param {Ctx} ctx
 * @param {readonly import('../../../src/record/row').Row[]} rows
 */
function taken(ctx, rows) {
  return ctx.lib.placesTaken(ctx.lib.ledgerView(rows, scopeOf(ctx)));
}

/** @param {Ctx} ctx @param {string} what */
export function buyerEmail(ctx, what = '') {
  const email = `delivered+${ctx.runId}${what}@resend.dev`;
  ctx.hide(email);
  ctx.hide(ctx.runId);
  return email;
}

/**
 * @param {Ctx} ctx
 */
export function confirmationSubject(ctx) {
  return ctx.lib.confirmationSubject(ctx.workshop);
}

/**
 * @param {Ctx} ctx
 * @param {string} subject
 * @param {string} since
 * @param {string} [to]
 */
async function resendFind(ctx, subject, since, to) {
  const key = ctx.get('RESEND_API_KEY');
  return until(ctx, async () => {
    const res = await ctx.fetch('https://api.resend.com/emails?limit=100', {
      headers: { authorization: `Bearer ${key}` },
    });
    if (!res.ok) throw new Error(`Resend list answered ${String(res.status)}`);
    const body = await /** @type {Promise<{ data?: Mail[] }>} */ (res.json());
    return (body.data ?? []).find(
      (mail) =>
        mail.subject === subject &&
        Date.parse(mail.created_at) >= Date.parse(since) &&
        (to === undefined || mail.to.includes(to)),
    );
  });
}

/** @param {Ctx} ctx @param {string} id */
async function resendHtml(ctx, id) {
  const res = await ctx.fetch(`https://api.resend.com/emails/${id}`, {
    headers: { authorization: `Bearer ${ctx.get('RESEND_API_KEY')}` },
  });
  if (!res.ok) return undefined;
  const body = await /** @type {Promise<{ html?: string | null }>} */ (
    res.json()
  );
  return body.html ?? undefined;
}

/**
 * The fields that hold the buyer's email and name, covered in screenshots.
 * @param {import('playwright').Page} page
 */
function buyerFields(page) {
  return [
    page.locator('input[name=email]'),
    page.locator('input[name=billingName]'),
    page.locator('#individualName'),
  ];
}

/** @param {import('playwright').Page} page @param {RegExp} pattern */
async function bodyHas(page, pattern) {
  return pattern.test((await pageText(page)).replace(/\s+/g, ' '));
}

const EMAIL_ON_PAGE =
  /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/;
const PLACES_LEFT =
  /\b(?:\d+\s+(?:places?|spots?|spaces?|tickets?)\s+(?:left|remaining|available)|(?:places?|spots?|spaces?)\s+left|only\s+\d+\s+(?:left|places?|spots?))\b/i;

/** @param {Ctx} ctx @returns {Promise<import('./output.mjs').Row>} */
async function home(ctx) {
  const w = ctx.workshop;
  /** @type {string[]} */
  const problems = [];
  /** @type {string[]} */
  const evidence = [];
  const seen = [];
  const sizes = [
    { name: 'home-402', kind: /** @type {const} */ ('webkit'), phone: true },
    {
      name: 'home-1440',
      kind: /** @type {const} */ ('chromium'),
      phone: false,
    },
  ];
  for (const size of sizes) {
    const context = await ctx.launch(size.kind, size.phone);
    try {
      const page = await context.newPage();
      await page.goto(ctx.site, { waitUntil: 'load', timeout: WAIT });
      const title = await page.title();
      if (!title.startsWith(`${w.title} | `)) {
        problems.push(
          `${size.name}: title "${title}" does not start with "${w.title} | "`,
        );
      }
      const card = page.getByTestId('hero-card');
      if (!(await card.isVisible()))
        problems.push(`${size.name}: intro panel not visible`);
      const text = await pageText(page);
      const facts = [
        { what: 'venue', value: w.venue.name },
        { what: 'venue address', value: w.venue.address },
      ];
      for (const { what, value } of facts) {
        if (!text.includes(value)) {
          problems.push(`${size.name}: ${what} "${value}" not on the page`);
        }
      }
      const html = await page.content();
      if (EMAIL_ON_PAGE.test(text) || /mailto:/i.test(html)) {
        problems.push(
          `${size.name}: an email address or mailto link is on the page`,
        );
      }
      const width = await page.evaluate(() => window.innerWidth);
      const videos = await page.evaluate(() =>
        [...document.querySelectorAll('video')].map((v) => ({
          muted: v.muted,
          paused: v.paused,
        })),
      );
      if (videos.length === 0 || videos.some((v) => !v.muted)) {
        problems.push(
          `${size.name}: ${String(videos.length)} videos, some not muted`,
        );
      }
      evidence.push(await ctx.shot(page, size.name));
      seen.push(
        `${size.name} (${String(width)}px): title "${title}", ${String(videos.length)} videos muted, ${String(videos.filter((v) => !v.paused).length)} playing`,
      );
    } finally {
      await context.close();
    }
  }
  return row(
    'home',
    problems.length === 0,
    problems.length === 0 ? seen.join('; ') : problems.join('; '),
    evidence,
  );
}

/**
 * @param {import('playwright').Page} page
 * @param {{ waiverRequired: boolean }} w
 */
export async function tickWaiverIfRequired(page, w) {
  if (!w.waiverRequired) return;
  await page.getByRole('checkbox', { name: /terms|waiver|agree/i }).check();
}

/**
 * Presses pay with the waiver unticked. Returns a problem unless Stripe shows
 * its required-field error and the page stays off /thanks/ for the whole
 * window the paid path waits for success.
 * @param {import('playwright').Page} page
 * @param {string} site
 * @returns {Promise<string | null>}
 */
export async function waiverRefusal(page, site) {
  await pressPay(page);
  const accepted = await page
    .waitForURL(`${site}/thanks/?session_id=*`, { timeout: 60_000 })
    .then(
      () => true,
      () => false,
    );
  if (accepted) return 'checkout accepted payment without the waiver tick';
  const waiver = page.getByRole('checkbox', { name: /terms|waiver|agree/i });
  const invalid = (await waiver.getAttribute('aria-invalid')) === 'true';
  const message = await page
    .getByText(/required|must (agree|accept)|please (agree|accept)/i)
    .first()
    .isVisible();
  return invalid || message
    ? null
    : 'checkout showed no required-field error on the waiver tick';
}

/** @param {Ctx} ctx @returns {Promise<import('./output.mjs').Row>} */
async function buy(ctx) {
  const w = ctx.workshop;
  const now = ctx.now();
  const quote = ctx.lib.priceAt(w, now);
  const sale = ctx.lib.saleStateOf(w, now);
  const expected = ctx.lib.formatPrice(quote.amount, quote.currency);
  const email = buyerEmail(ctx);
  const context = await ctx.launch('chromium', false);
  try {
    const home = await context.newPage();
    await home.goto(ctx.site, { waitUntil: 'load', timeout: WAIT });
    const href = await home.getByTestId('buy-link').getAttribute('href');
    if (href === null) {
      return row(
        'buy',
        false,
        `no buy link on the page; sale state is ${sale}`,
      );
    }
    const why =
      quote.tier === 'early'
        ? `the early bird deadline has not passed (sale state ${sale}), so the button takes the early bird link at ${expected}`
        : `the early bird is over or absent (sale state ${sale}), so the button takes the standard link at ${expected}`;
    const page = await context.newPage();
    await page.goto(href, { timeout: WAIT });
    await useUsd(page);
    /** @type {string[]} */
    const problems = [];
    const total = (
      await page
        .locator('[data-testid=line-item-total-amount]')
        .first()
        .innerText({ timeout: WAIT })
        .catch(() => '')
    )
      .replace(/\s+/g, ' ')
      .trim();
    if (total !== expected)
      problems.push(`total due "${total}", expected ${expected}`);

    await page.fill('input[name=email]', email);
    const link = await linkNotOffered(page);
    if (link.error !== null) problems.push(link.error);

    await page.waitForSelector('input[name=cardNumber]', { timeout: WAIT });
    await page.fill('input[name=cardNumber]', CARD.visa.number);
    await page.fill('input[name=cardExpiry]', '12 / 34');
    await page.fill('input[name=cardCvc]', CARD.visa.cvc);
    await fillBuyer(page, email);
    const instagram = page.getByLabel(/instagram/i).first();
    if ((await instagram.count()) === 0)
      problems.push('no Instagram field on checkout');
    else await instagram.fill(INSTAGRAM);

    const waiver = page.getByRole('checkbox', { name: /terms|waiver|agree/i });
    let waiverSaw = 'no waiver tick (the workshop file does not require one)';
    if (w.waiverRequired) {
      if ((await waiver.count()) === 0) {
        problems.push(
          'the workshop requires a waiver but checkout shows no tick',
        );
      } else {
        const refusal = await waiverRefusal(page, ctx.site);
        if (refusal === null) waiverSaw = 'checkout refused without the tick';
        else problems.push(refusal);
        await tickWaiverIfRequired(page, w);
      }
    } else if ((await waiver.count()) > 0) {
      problems.push(
        'a waiver tick is offered but the workshop file does not require one',
      );
    }
    const checkoutShot = await ctx.shot(page, 'checkout-filled', {
      mask: buyerFields(page),
    });
    if (problems.length > 0) {
      return row('buy', false, problems.join('; '), [checkoutShot]);
    }
    await pressPay(page);
    await page.waitForURL(`${ctx.site}/thanks/?session_id=*`, {
      timeout: 60_000,
    });
    const sessionId = new URL(page.url()).searchParams.get('session_id') ?? '';
    ctx.state.paid = {
      sessionId,
      email,
      amount: quote.amount,
      tier: quote.tier,
    };
    ctx.state.buyStartedAt = now.toISOString();
    return row(
      'buy',
      true,
      `button chose the ${quote.tier} link because ${why}; checkout total ${total}; card 4242; Link not offered; ${waiverSaw}; Instagram field filled; paid as ${sessionId}`,
      [checkoutShot, sessionId],
    );
  } finally {
    await context.close();
  }
}

/** @param {Ctx} ctx @returns {Promise<import('./output.mjs').Row>} */
async function thanks(ctx) {
  const paid = ctx.state.paid;
  if (paid === undefined)
    return row('thanks', false, 'step buy did not produce a payment');
  const when = ctx.lib.workshopWhen(ctx.workshop);
  const context = await ctx.launch('chromium', false);
  try {
    const page = await context.newPage();
    await page.goto(`${ctx.site}/thanks/?session_id=${paid.sessionId}`, {
      timeout: WAIT,
    });
    const text = (await pageText(page)).replace(/\s+/g, ' ');
    const wanted = [
      ['heading Thank you', /thank you/i.test(text)],
      ['title', text.includes(ctx.workshop.title)],
      ['date', text.includes(when.date)],
      ['start time', text.includes(when.startTime)],
      ['venue', text.includes(when.place)],
    ];
    const missing = wanted
      .filter(([, ok]) => !ok)
      .map(([what]) => String(what));
    const shot = await ctx.shot(page, 'thanks');
    return row(
      'thanks',
      missing.length === 0,
      missing.length === 0
        ? `thanks page shows title, ${when.date}, ${when.startTime} and ${when.place}`
        : `thanks page is missing: ${missing.join(', ')}`,
      [shot],
    );
  } finally {
    await context.close();
  }
}

/** @param {Ctx} ctx @returns {Promise<import('./output.mjs').Row>} */
async function record(ctx) {
  const paid = ctx.state.paid;
  if (paid === undefined)
    return row('record', false, 'step buy did not produce a payment');
  const found = await until(ctx, async () => {
    const rows = await recordRows(ctx);
    const mine = rows.find(
      (r) => r.kind === 'payment' && r.sessionId === paid.sessionId,
    );
    return mine === undefined ? undefined : { rows, mine };
  });
  if (found === undefined) {
    return row(
      'record',
      false,
      `no payment row for ${paid.sessionId} after ${String(WAIT_ROW_MS / 1000)}s: the webhook did not deliver`,
    );
  }
  const { rows, mine } = found;
  if (mine.kind !== 'payment')
    return row('record', false, 'row is not a payment');
  const number = ctx.lib.bookingNumber(rows, scopeOf(ctx), paid.sessionId);
  /** @type {string[]} */
  const problems = [];
  if (mine.amount !== paid.amount)
    problems.push(
      `amount ${String(mine.amount)}, expected ${String(paid.amount)}`,
    );
  if (mine.buyerEmail !== paid.email)
    problems.push('buyer email differs from the one typed');
  if (mine.instagram !== INSTAGRAM)
    problems.push(`instagram "${String(mine.instagram)}"`);
  if (mine.buyerName === null) problems.push('no buyer name');
  if (number === undefined) problems.push('no booking number');
  ctx.state.bookingNumber = number;
  return row(
    'record',
    problems.length === 0,
    problems.length === 0
      ? `payment row ${mine.sessionId} arrived through the webhook, status ${mine.status}, ${ctx.lib.formatPrice(mine.amount, mine.currency.toUpperCase())}, booking number ${String(number)}, instagram and name stored`
      : problems.join('; '),
    [paid.sessionId],
  );
}

/**
 * @param {readonly unknown[]} rows `{ kind, event }` rows, one per log entry
 * @param {string} kind
 * @returns {string | undefined} the problem, or undefined when the row is sent
 */
export function outboxProblem(rows, kind) {
  const mine = rows.filter(
    (r) =>
      typeof r === 'object' && r !== null && 'kind' in r && r.kind === kind,
  );
  if (mine.length === 0) return `no ${kind} outbox row for this session`;
  const events = mine.map((r) =>
    'event' in r && typeof r.event === 'string' ? r.event : '',
  );
  return events.includes('sent')
    ? undefined
    : `${kind} outbox row is not sent (log: ${events.filter((e) => e !== '').join(', ') || 'empty'})`;
}

/** @param {Ctx} ctx @returns {Promise<import('./output.mjs').Row>} */
async function email(ctx) {
  const paid = ctx.state.paid;
  const since = ctx.state.buyStartedAt;
  if (paid === undefined || since === undefined) {
    return row('email', false, 'step buy did not produce a payment');
  }
  /** @type {string[]} */
  const problems = [];
  /** @type {string[]} */
  const evidence = [];
  const subject = confirmationSubject(ctx);
  const mail = await resendFind(ctx, subject, since, paid.email);
  let saw = '';
  if (mail === undefined) {
    problems.push(`no Resend message "${subject}" to the buyer`);
  } else {
    const done = await until(
      ctx,
      async () => {
        const again = await resendFind(ctx, subject, since, paid.email);
        return again?.last_event === 'delivered' ? again : undefined;
      },
      60_000,
    );
    const event = (done ?? mail).last_event;
    if (event !== 'delivered')
      problems.push(`confirmation last event is ${event}, not delivered`);
    saw = `confirmation "${subject}" ${event}`;
    const html = await resendHtml(ctx, mail.id);
    if (html !== undefined)
      evidence.push(ctx.save('emails/confirmation.html', html));
    else saw += ' (Resend gave no HTML)';
  }
  const outbox = await until(ctx, async () => {
    const rows = await ctx.outbox(paid.sessionId);
    return outboxProblem(rows, 'confirmation') === undefined ? rows : undefined;
  });
  const outboxSaid = outboxProblem(
    outbox ?? (await ctx.outbox(paid.sessionId)),
    'confirmation',
  );
  if (outboxSaid !== undefined) problems.push(outboxSaid);
  else saw += '; confirmation outbox row sent';
  const number = ctx.state.bookingNumber;
  const noticeSubject = `Booking ${String(number)} of ${String(ctx.workshop.capacity)}: ${ctx.workshop.title}`;
  const notice =
    number === undefined
      ? undefined
      : await resendFind(ctx, noticeSubject, since);
  if (notice === undefined)
    problems.push(`no organiser notice "${noticeSubject}"`);
  else saw += `; organiser notice "${noticeSubject}" ${notice.last_event}`;
  return row(
    'email',
    problems.length === 0,
    problems.length === 0 ? saw : problems.join('; '),
    evidence,
  );
}

/** @param {Ctx} ctx @returns {Promise<import('./output.mjs').Row>} */
async function freeBooking(ctx) {
  const stripe = ctx.stripe();
  const link = await stripe.paymentLinks.retrieve(
    ctx.get('SANDBOX_TEST_LINK_ID'),
  );
  if (!link.active)
    return row('free-booking', false, 'the test link is not active');
  const couponId = ctx.lib.testCouponId(
    ctx.workshop.stripeLookupKey,
    ctx.workshop.testBooking.limit,
  );
  const promos = await stripe.promotionCodes.list({
    coupon: couponId,
    active: true,
    limit: 1,
  });
  const [promo] = promos.data;
  if (promo === undefined)
    return row(
      'free-booking',
      false,
      'Stripe has no active promotion code for the test coupon',
    );
  ctx.hide(promo.code);
  const before = taken(ctx, await recordRows(ctx));
  const email = buyerEmail(ctx, '+no_cost_orders');
  const startedAt = ctx.now().toISOString();
  const context = await ctx.launch('chromium', false);
  try {
    const page = await context.newPage();
    await page.goto(
      `${link.url}?prefilled_email=${encodeURIComponent(email)}`,
      { timeout: WAIT },
    );
    await page.waitForSelector('input[name=billingName]', { timeout: WAIT });
    await useUsd(page);
    const box = await promotionBox(page);
    await box.fill(promo.code);
    await box.press('Enter');
    const total = await waitForText(
      page,
      /^\$0\.00$|^Total due today\s*\$0\.00$|\$0\.00/,
      20_000,
    );
    const mask = [box, page.getByText(promo.code), ...buyerFields(page)];
    const shot = await ctx.shot(page, 'free-checkout', { mask });
    if (total === undefined || !DOLLARS.test(total)) {
      return row(
        'free-booking',
        false,
        'the total did not reach $0.00 after the code',
        [shot],
      );
    }
    await fillFreeBuyer(page, email);
    const instagram = page.getByLabel(/instagram/i).first();
    if (await instagram.isVisible()) await instagram.fill(INSTAGRAM);
    await tickWaiverIfRequired(page, ctx.workshop);
    await pressPay(page);
    await page.waitForURL(`${ctx.site}/thanks/?session_id=*`, {
      timeout: 60_000,
    });
    const sessionId = new URL(page.url()).searchParams.get('session_id') ?? '';
    const found = await until(ctx, async () => {
      const rows = await recordRows(ctx);
      const mine = rows.find(
        (r) => r.kind === 'payment' && r.sessionId === sessionId,
      );
      return mine === undefined ? undefined : { rows, mine };
    });
    if (found === undefined)
      return row('free-booking', false, `no record row for ${sessionId}`, [
        shot,
      ]);
    const after = taken(ctx, found.rows);
    /** @type {string[]} */
    const problems = [];
    if (!ctx.lib.isTestBooking(found.mine))
      problems.push('the row is not a test booking');
    if (found.mine.amount !== 0)
      problems.push(`amount ${String(found.mine.amount)}, expected 0`);
    if (after !== before)
      problems.push(
        `places taken moved from ${String(before)} to ${String(after)}`,
      );
    const noticeSubject = `Test booking, holds no place: ${ctx.workshop.title}`;
    const notice = await resendFind(ctx, noticeSubject, startedAt);
    if (notice === undefined)
      problems.push(`no organiser notice "${noticeSubject}"`);
    const noticeRows = await until(ctx, async () => {
      const rows = await ctx.outbox(sessionId);
      return outboxProblem(rows, 'organiser-notice') === undefined
        ? rows
        : undefined;
    });
    const noticeSaid = outboxProblem(
      noticeRows ?? (await ctx.outbox(sessionId)),
      'organiser-notice',
    );
    if (noticeSaid !== undefined)
      problems.push(`this run's session ${sessionId}: ${noticeSaid}`);
    return row(
      'free-booking',
      problems.length === 0,
      problems.length === 0
        ? `test link, code applied, total $0.00, record row ${sessionId} is a test booking, places taken stayed ${String(before)}, organiser notice marked test and its outbox row for this session is sent`
        : problems.join('; '),
      [shot, sessionId],
    );
  } finally {
    await context.close();
  }
}

/** @param {Ctx} ctx @returns {Promise<import('./output.mjs').Row>} */
async function refund(ctx) {
  const paid = ctx.state.paid;
  if (paid === undefined)
    return row('refund', false, 'step buy did not produce a payment');
  const stripe = ctx.stripe();
  const session = await stripe.checkout.sessions.retrieve(paid.sessionId);
  const intent =
    typeof session.payment_intent === 'string'
      ? session.payment_intent
      : session.payment_intent?.id;
  if (intent === undefined)
    return row('refund', false, 'the session has no payment intent');
  const before = taken(ctx, await recordRows(ctx));
  const made = await stripe.refunds
    .create(
      { payment_intent: intent },
      { idempotencyKey: `sandbox-run-refund-${ctx.runId}` },
    )
    .catch((/** @type {unknown} */ error) => {
      if (
        error instanceof Error &&
        'type' in error &&
        error.type === 'StripePermissionError'
      )
        return undefined;
      throw error;
    });
  if (made === undefined) {
    return row(
      'refund',
      false,
      'the key cannot refund: it needs the Charges and Refunds write permission',
    );
  }
  const found = await until(ctx, async () => {
    const rows = await recordRows(ctx);
    const mine = rows.find(
      (r) => r.kind === 'refund' && r.paymentIntent === intent,
    );
    return mine === undefined ? undefined : rows;
  });
  if (found === undefined) {
    return row(
      'refund',
      false,
      `refund ${made.id} made, but no refund row arrived through the webhook`,
    );
  }
  const after = taken(ctx, found);
  const down = after === before - 1;
  ctx.state.refunded = { sessionId: paid.sessionId, takenBefore: before };
  return row(
    'refund',
    down,
    down
      ? `refund ${made.id} (${String(made.status)}) arrived as a record row; places taken went ${String(before)} to ${String(after)}, so places left went up by one`
      : `refund row arrived but places taken went ${String(before)} to ${String(after)}`,
    [made.id],
  );
}

/** @param {Ctx} ctx @returns {Promise<import('./output.mjs').Row>} */
async function places(ctx) {
  /** @type {string[]} */
  const problems = [];
  const context = await ctx.launch('chromium', false);
  let seen;
  try {
    const page = await context.newPage();
    await page.goto(ctx.site, { waitUntil: 'load', timeout: WAIT });
    await page.waitForTimeout(4000);
    if (await bodyHas(page, PLACES_LEFT))
      problems.push('the page shows a places-left count');
    const availability = page.getByTestId('availability');
    if ((await availability.count()) > 0 && (await availability.isVisible())) {
      const text = (await availability.innerText()).trim();
      if (/\d/.test(text))
        problems.push(`the availability line shows "${text}"`);
    }
    seen = 'no places-left count on the page';
  } finally {
    await context.close();
  }
  const rows = await recordRows(ctx);
  const view = ctx.lib.ledgerView(rows, scopeOf(ctx));
  const derived = ctx.lib.placesTaken(view);
  const w = ctx.workshop;
  const res = await ctx.fetch(`${ctx.site}/api/availability/${w.slug}`);
  /** @type {{ kind?: string; count?: number }} */
  const body = res.ok ? /** @type {never} */ (await res.json()) : {};
  if (!res.ok)
    problems.push(`availability endpoint answered ${String(res.status)}`);
  problems.push(
    ...placesProblems({
      body,
      attendees: view.attendees,
      derived,
      refunded: ctx.state.refunded,
    }),
  );
  const refundedSeen = ctx.state.refunded;
  if (refundedSeen !== undefined) {
    const door = ctx.lib.buildDoorList(rows, {
      label: w.stripeLookupKey,
      capacity: w.capacity,
      price: w.price,
      earlyBirdPrice: w.earlyBird?.price ?? null,
      currency: w.currency,
      zone: w.start.zone,
    });
    const mine = door.bookings.find((b) => b.email === ctx.state.paid?.email);
    if (mine?.state !== 'refunded')
      problems.push(
        `the door list shows this run's refunded buyer as "${mine?.state ?? 'absent'}", expected refunded`,
      );
  }
  return row(
    'places',
    problems.length === 0,
    problems.length === 0
      ? `${seen}; availability endpoint kind ${String(body.kind)}${body.kind === 'known' ? ` with ${String(body.count)} taken, equal to the ${String(countedAnyState(view.attendees))} attendees the record holds in any state` : ''}; record derives ${String(derived)} places taken${refundedSeen === undefined ? '' : `, down from ${String(refundedSeen.takenBefore)} before the refund; the door list shows the refunded buyer as refunded`}`
      : problems.join('; '),
  );
}

/**
 * Stripe's link `count` is the completed sessions and never drops on a refund
 * (docs/decisions/capacity.md), so it is compared with the attendees the
 * record holds in any state, refunded included. Failed attempts are not
 * completed sessions and are left out.
 * @param {readonly { state: string }[]} attendees
 */
function countedAnyState(attendees) {
  return attendees.filter((a) => a.state !== 'failed').length;
}

/**
 * @param {object} input
 * @param {{ kind?: string; count?: number }} input.body
 * @param {readonly { state: string }[]} input.attendees
 * @param {number} input.derived places taken as the record derives them
 * @param {{ takenBefore: number } | undefined} input.refunded
 * @returns {string[]}
 */
export function placesProblems({ body, attendees, derived, refunded }) {
  /** @type {string[]} */
  const problems = [];
  const anyState = countedAnyState(attendees);
  if (body.kind !== 'known') {
    problems.push(
      `availability answered kind ${String(body.kind)}, not known, so the count was not checked against the record`,
    );
  } else if (body.count !== anyState) {
    problems.push(
      `availability says ${String(body.count)} taken, the record holds ${String(anyState)} attendees in any state`,
    );
  }
  if (refunded !== undefined && derived >= refunded.takenBefore) {
    problems.push(
      `places taken in the record is ${String(derived)}, it was ${String(refunded.takenBefore)} before the refund, so places left did not go up`,
    );
  }
  return problems;
}

/**
 * @param {{ name: string; email: string | null; instagram: string | null }} mine
 * @returns {string[]}
 */
export function doorRowProblems(mine) {
  /** @type {string[]} */
  const problems = [];
  if (mine.name !== BUYER_NAME)
    problems.push(
      `this run's door-list row has name "${mine.name}", expected "${BUYER_NAME}"`,
    );
  if (mine.email === null)
    problems.push(`this run's door-list row has no email`);
  if (mine.instagram !== INSTAGRAM)
    problems.push(
      `this run's door-list row has Instagram "${mine.instagram ?? 'none'}", expected "${INSTAGRAM}"`,
    );
  return problems;
}

/** @param {Ctx} ctx @returns {Promise<import('./output.mjs').Row>} */
async function doorList(ctx) {
  const res = await ctx.fetch(`${ctx.site}/admin`, { redirect: 'manual' });
  const where = res.headers.get('location') ?? '';
  /** @type {string[]} */
  const problems = [];
  if (res.status !== 302)
    problems.push(`/admin answered ${String(res.status)}, expected 302`);
  else if (!/cloudflareaccess\.com|\/cdn-cgi\/access\//.test(where)) {
    problems.push('/admin redirects somewhere that is not the Access login');
  }
  const w = ctx.workshop;
  const rows = await recordRows(ctx);
  const door = ctx.lib.buildDoorList(rows, {
    label: w.stripeLookupKey,
    capacity: w.capacity,
    price: w.price,
    earlyBirdPrice: w.earlyBird?.price ?? null,
    currency: w.currency,
    zone: w.start.zone,
  });
  const email = ctx.state.paid?.email;
  const mine =
    email === undefined
      ? undefined
      : door.bookings.find((b) => b.email === email);
  if (email === undefined) problems.push('step buy did not produce a payment');
  else if (mine === undefined)
    problems.push(
      `no door-list row for this run's buyer; saw ${String(door.bookings.length)} rows, none with that email`,
    );
  else problems.push(...doorRowProblems(mine));
  return row(
    'door-list',
    problems.length === 0,
    problems.length === 0
      ? `/admin answered 302 to the Access login (the page is locked; it was not rendered); the door list built here from the record has ${String(door.bookings.length)} rows and this run's buyer row carries name, email and Instagram`
      : problems.join('; '),
  );
}

const CLOUDFLARE = [
  'CLOUDFLARE_API_TOKEN',
  'CLOUDFLARE_ACCOUNT_ID',
  'ATTENDEES_DATABASE_ID',
];

/** @type {readonly import('./plan.mjs').Step[]} */
export const STEPS = [
  { id: 'home', title: 'Home page at 402px and 1440px', needs: [], run: home },
  {
    id: 'buy',
    title: 'Buy with test card 4242, Link off, waiver',
    needs: [],
    run: buy,
  },
  { id: 'thanks', title: 'Thanks page facts', needs: [], run: thanks },
  {
    id: 'record',
    title: 'Payment row through the webhook, booking number',
    needs: CLOUDFLARE,
    run: record,
  },
  {
    id: 'email',
    title: 'Confirmation delivered, organiser notice sent',
    needs: ['RESEND_API_KEY', ...CLOUDFLARE],
    run: email,
  },
  {
    id: 'free-booking',
    title: 'Free test booking on the hidden test link',
    needs: [
      'STRIPE_SECRET_KEY',
      'SANDBOX_TEST_LINK_ID',
      'RESEND_API_KEY',
      ...CLOUDFLARE,
    ],
    run: freeBooking,
  },
  {
    id: 'refund',
    title: 'Refund through the Stripe API',
    needs: ['STRIPE_SECRET_KEY', ...CLOUDFLARE],
    run: refund,
  },
  {
    id: 'places',
    title: 'No places-left count; record agrees',
    needs: CLOUDFLARE,
    run: places,
  },
  {
    id: 'door-list',
    title:
      "Door list page locked; list derived from the record holds this run's buyer",
    needs: CLOUDFLARE,
    run: doorList,
  },
];
