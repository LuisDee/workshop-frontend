import {
  EARLY_ENDED_KEY,
  EARLY_SETTLED_KEY,
  isPublicLink,
  roleOfLink,
  WORKSHOP_METADATA_KEY,
} from '../stripe/desired';
import { sellingTier } from '../stripe/offer';
import { StripePermissionDenied } from '../stripe/gateway';
import { KeyRefused } from '../stripe/guarded';
import type { ObservedLink } from '../stripe/model';
import type { Failure, LinkReader, Places } from './types';

export interface ReadOptions {
  readonly timeoutMs: number;
  readonly now: () => Date;
  readonly log: (line: Record<string, unknown>) => void;
}

const UNKNOWN: Places = { kind: 'unknown' };

class Timeout extends Error {}

class Unknown extends Error {
  constructor(readonly reason: Failure) {
    super(reason);
  }
}

function reasonFor(error: unknown): Failure {
  if (error instanceof Unknown) return error.reason;
  if (error instanceof Timeout) return 'timeout';
  if (error instanceof StripePermissionDenied) return 'permission';
  return 'stripe';
}

export interface WorkshopKey {
  readonly lookupKey: string;
  readonly earlyAllowed?: boolean;
  readonly earlyPlaces?: number | undefined;
  /** The 100% coupon of the test link, to tell its free sessions from paid ones. */
  readonly testCouponId?: string | undefined;
}

const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

/**
 * Places left come from Stripe alone: the places each active link still has.
 * By the share rule they sum to the pool, so the build's capacity is not
 * needed, and a capacity raised in Stripe shows before the next deploy.
 */
async function paidOnTestLinks(
  reader: LinkReader,
  links: readonly ObservedLink[],
  { lookupKey, testCouponId }: WorkshopKey,
): Promise<number> {
  const sessions = links
    .filter(
      (link) =>
        link.metadata[WORKSHOP_METADATA_KEY] === lookupKey &&
        roleOfLink(link) === 'test',
    )
    .reduce((sum, link) => sum + (isCount(link.count) ? link.count : 0), 0);
  if (sessions === 0) return 0;
  if (testCouponId === undefined || reader.getCoupon === undefined) {
    throw new Unknown('malformed');
  }
  const coupon = await reader.getCoupon(testCouponId);
  if (coupon === undefined || !isCount(coupon.timesRedeemed)) {
    throw new Unknown('malformed');
  }
  return Math.max(0, sessions - coupon.timesRedeemed);
}

function placesOf(
  links: readonly ObservedLink[],
  { lookupKey, earlyAllowed, earlyPlaces }: WorkshopKey,
  readAt: string,
  paidOnTest: number,
): Places {
  const ours = links.filter((link) => isPublicLink(link, lookupKey));
  if (ours.length === 0) throw new Unknown('link-missing');
  let sold = paidOnTest;
  let left = 0;
  let handClosed = false;
  for (const link of ours) {
    if (!isCount(link.count) || !isCount(link.limit)) {
      throw new Unknown('malformed');
    }
    sold += link.count;
    const open = Math.max(0, link.limit - link.count);
    if (link.active) left += open;
    else {
      const ended = link.metadata[EARLY_ENDED_KEY];
      if (ended !== undefined && link.metadata[EARLY_SETTLED_KEY] !== ended) {
        throw new Unknown('settling');
      }
      if (open > 0 && ended === undefined) handClosed = true;
    }
  }
  left = Math.max(0, left - paidOnTest);
  if (!Number.isSafeInteger(sold + left)) throw new Unknown('malformed');
  if (left === 0 && handClosed) return { kind: 'closed', readAt };
  const tier =
    left > 0 ? sellingTier(ours, earlyAllowed, earlyPlaces) : undefined;
  return {
    kind: 'known',
    ...(tier === undefined ? {} : { tier }),
    limit: sold + left,
    count: sold,
    left,
    soldOut: left === 0,
    readAt,
  };
}

async function raced<T>(work: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expiry = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Timeout());
    }, timeoutMs);
  });
  try {
    return await Promise.race([work, expiry]);
  } finally {
    clearTimeout(timer);
  }
}

export async function readPlaces(
  reader: LinkReader,
  workshop: WorkshopKey,
  options: ReadOptions,
): Promise<Places> {
  try {
    const links = await raced(
      Promise.resolve().then(() => reader.listLinks()),
      options.timeoutMs,
    );
    const paidOnTest = await raced(
      paidOnTestLinks(reader, links, workshop),
      options.timeoutMs,
    );
    const places = placesOf(
      links,
      workshop,
      options.now().toISOString(),
      paidOnTest,
    );
    options.log({ event: 'availability', outcome: 'known' });
    return places;
  } catch (error) {
    if (error instanceof KeyRefused) throw error;
    options.log({
      event: 'availability',
      outcome: 'unknown',
      reason: reasonFor(error),
    });
    return UNKNOWN;
  }
}
