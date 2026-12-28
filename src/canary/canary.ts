import type { Workshop } from '../lib/content-schema';
import { formatPrice, priceAt } from '../lib/price';
import { isSelling, saleStateOf } from '../lib/sale-state';
import { describeStatus, parseStatus } from '../record/status';
import { inactiveMessage } from '../stripe/desired';

export const FETCH_TIMEOUT_MS = 10_000;
export const CHECKOUT_TIMEOUT_MS = 30_000;

export interface TextResponse {
  readonly status: number;
  readonly text: string;
}

export interface CheckoutObservation {
  readonly status: number;
  readonly finalUrl: string;
  readonly bodyText: string;
}

export interface Expected {
  readonly title: string;
  readonly slug: string;
  readonly tier: 'early' | 'standard';
  readonly prices: readonly string[];
  readonly inactive: string;
}

export interface CanaryInput {
  readonly siteUrl: string;
  readonly workshop: Workshop;
  readonly now: Date;
  readonly fetch: (url: string) => Promise<TextResponse>;
  readonly readCheckout: (href: string) => Promise<CheckoutObservation>;
  readonly timeoutMs?: number;
  readonly checkoutTimeoutMs?: number;
}

export function expectedFor(
  workshop: Workshop,
  now: Date,
  tier?: Expected['tier'],
): Expected {
  const quote = priceAt(workshop, now, tier);
  return {
    title: workshop.title,
    slug: workshop.slug,
    tier: quote.tier,
    prices: [formatPrice(quote.amount, quote.currency)],
    inactive: inactiveMessage(workshop),
  };
}

const STRIPE_LINK = /^https:\/\/(buy|book|donate)\.stripe\.com\/\S+$/;

export function isStripeLink(href: string): boolean {
  return STRIPE_LINK.test(href);
}

const STRIPE_HOST = /^https:\/\/([a-z0-9-]+\.)?stripe\.com(\/|$)/;

export function isStripeHost(url: string): boolean {
  return STRIPE_HOST.test(url);
}

export function findBuyHref(html: string, standard = false): string | null {
  const tag = standard
    ? /<a\b[^>]*\bdata-testid=["']standard-fallback["'][^>]*>/i.exec(html)
    : /<a\b[^>]*\bdata-testid=["']buy-link["'][^>]*>/i.exec(html);
  if (tag === null) return null;
  const href = /\bhref=(?:"([^"]*)"|'([^']*)')/i.exec(tag[0]);
  return href?.[1] ?? href?.[2] ?? null;
}

const squash = (text: string) => text.replace(/\s+/g, ' ');

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`no answer within ${String(ms)} ms`));
    }, ms);
  });
  return Promise.race([work, limit]).finally(() => {
    clearTimeout(timer);
  });
}

async function attempt<T>(
  work: () => Promise<T>,
  ms: number,
): Promise<{ ok: true; value: T } | { ok: false; error: string }> {
  try {
    return { ok: true, value: await withTimeout(work(), ms) };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

function joinUrl(siteUrl: string, pathname: string): string {
  return `${siteUrl.replace(/\/+$/, '')}${pathname}`;
}

export async function runCanary(input: CanaryInput): Promise<string[]> {
  const { workshop, now } = input;
  const timeoutMs = input.timeoutMs ?? FETCH_TIMEOUT_MS;
  const checkoutMs = input.checkoutTimeoutMs ?? CHECKOUT_TIMEOUT_MS;

  const failures: string[] = [];
  const sale = saleStateOf(workshop, now);
  const selling = isSelling(sale);

  const pageUrl = joinUrl(input.siteUrl, '/');
  const page = await attempt(() => input.fetch(pageUrl), timeoutMs);
  const availabilityUrl = joinUrl(
    input.siteUrl,
    `/api/availability/${workshop.slug}`,
  );
  const availability = await attempt(
    () => input.fetch(availabilityUrl),
    timeoutMs,
  );
  const answer =
    availability.ok && availability.value.status === 200
      ? availabilityAnswer(availability.value.text)
      : undefined;
  const want = expectedFor(workshop, now, answer?.tier);
  let href: string | null = null;
  if (!page.ok) {
    failures.push(`page: expected 200 from ${pageUrl}, got ${page.error}`);
  } else if (page.value.status !== 200) {
    failures.push(
      `page: expected 200 from ${pageUrl}, got ${String(page.value.status)}`,
    );
  } else {
    href = findBuyHref(page.value.text);
    if (selling && href && isStripeLink(href) && want.tier === 'standard') {
      href = findBuyHref(page.value.text, true) ?? href;
    }
    if (!selling) {
      if (href !== null) {
        failures.push(
          `buy link: expected none while the workshop is ${sale}, found ${href}`,
        );
      }
      href = null;
    } else if (href === null) {
      failures.push(
        'buy link: expected an anchor with data-testid="buy-link", found none',
      );
    } else if (!isStripeLink(href)) {
      failures.push(
        `buy link: expected a https://buy.stripe.com/ address, got ${href}`,
      );
      href = null;
    }
  }

  if (href !== null) {
    const link = href;
    const checkout = await attempt(() => input.readCheckout(link), checkoutMs);
    if (!checkout.ok) {
      failures.push(`checkout: could not read ${link}, got ${checkout.error}`);
    } else {
      const { status, bodyText } = checkout.value;
      const text = squash(bodyText);
      if (status !== 200) {
        failures.push(
          `checkout: expected 200 from ${link}, got ${String(status)}`,
        );
      } else if (!isStripeHost(checkout.value.finalUrl)) {
        failures.push(
          `checkout: expected to stay on stripe.com, ended on ${checkout.value.finalUrl}`,
        );
      } else if (text.includes(want.inactive)) {
        failures.push(
          `checkout: expected an active link, got the inactive message "${want.inactive}"`,
        );
      } else {
        if (!text.includes(want.title)) {
          failures.push(
            `checkout: expected the title "${want.title}", got "${text.slice(0, 120)}"`,
          );
        }
        if (!want.prices.some((price) => text.includes(price))) {
          failures.push(
            `checkout: expected the price ${want.prices.join(' or ')}, got "${text.slice(0, 120)}"`,
          );
        }
      }
    }
  }

  if (!availability.ok) {
    failures.push(
      `availability: expected 200 from ${availabilityUrl}, got ${availability.error}`,
    );
  } else if (availability.value.status !== 200) {
    failures.push(
      `availability: expected 200 from ${availabilityUrl}, got ${String(availability.value.status)}`,
    );
  } else {
    const kind = answer?.kind;
    if (!selling) {
      if (kind !== 'closed') {
        failures.push(
          `availability: expected kind "closed" while the workshop is ${sale}, got ${kind === undefined ? 'an unreadable answer' : `"${kind}"`}`,
        );
      }
    } else if (kind === 'unknown') {
      failures.push(
        'availability: expected kind "known", got "unknown" (the server cannot read Stripe)',
      );
    } else if (kind !== 'known') {
      failures.push(
        `availability: expected kind "known", got ${kind === undefined ? 'an unreadable answer' : `"${kind}"`}`,
      );
    }
  }

  const thanksUrl = joinUrl(input.siteUrl, '/thanks/');
  const thanks = await attempt(() => input.fetch(thanksUrl), timeoutMs);
  if (!thanks.ok) {
    failures.push(
      `thanks: expected 200 from ${thanksUrl}, got ${thanks.error}`,
    );
  } else if (thanks.value.status !== 200) {
    failures.push(
      `thanks: expected 200 from ${thanksUrl}, got ${String(thanks.value.status)}`,
    );
  } else if (!squash(thanks.value.text).includes(want.title)) {
    failures.push(`thanks: expected the title "${want.title}", not found`);
  }

  const recordUrl = joinUrl(input.siteUrl, '/api/record/status');
  const record = await attempt(() => input.fetch(recordUrl), timeoutMs);
  if (!record.ok) {
    failures.push(
      `record: expected 200 from ${recordUrl}, got ${record.error}`,
    );
  } else if (record.value.status !== 200) {
    failures.push(
      `record: expected 200 from ${recordUrl}, got ${String(record.value.status)}`,
    );
  } else {
    const status = parseStatus(record.value.text);
    if (status === undefined) {
      failures.push(
        `record: expected a status answer from ${recordUrl}, got "${record.value.text.slice(0, 80)}"`,
      );
    } else if (status.state !== 'ok') {
      failures.push(
        `record: expected state "ok", got "${status.state}" (${describeStatus(status)})`,
      );
    }
  }

  return failures;
}

function availabilityAnswer(text: string) {
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed === 'object' && parsed !== null && 'kind' in parsed) {
      const kind = typeof parsed.kind === 'string' ? parsed.kind : undefined;
      const tier =
        kind === 'known' && 'tier' in parsed && parsed.tier === 'standard'
          ? ('standard' as const)
          : undefined;
      return { kind, tier };
    }
  } catch {
    return undefined;
  }
  return undefined;
}
