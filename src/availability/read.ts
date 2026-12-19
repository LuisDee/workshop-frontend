import {
  EARLY_ENDED_KEY,
  EARLY_SETTLED_KEY,
  WORKSHOP_METADATA_KEY,
} from '../stripe/desired';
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
}

const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

/**
 * Places left come from Stripe alone: the places each active link still has.
 * By the share rule they sum to the pool, so the build's capacity is not
 * needed, and a capacity raised in Stripe shows before the next deploy.
 */
function placesOf(
  links: readonly ObservedLink[],
  { lookupKey }: WorkshopKey,
  readAt: string,
): Places {
  const ours = links.filter(
    (link) => link.metadata[WORKSHOP_METADATA_KEY] === lookupKey,
  );
  if (ours.length === 0) throw new Unknown('link-missing');
  let sold = 0;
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
  if (!Number.isSafeInteger(sold + left)) throw new Unknown('malformed');
  if (left === 0 && handClosed) return { kind: 'closed', readAt };
  return {
    kind: 'known',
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
    const places = placesOf(links, workshop, options.now().toISOString());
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
