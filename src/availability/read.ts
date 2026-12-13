import { WORKSHOP_METADATA_KEY } from '../stripe/desired';
import { StripePermissionDenied } from '../stripe/gateway';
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
  readonly capacity: number;
}

/**
 * Stripe counts sales per link, and the workshop has one link per price. The
 * places sold are the sum over every link of the workshop, open or not, and
 * any link whose count cannot be read makes the whole answer unknown.
 */
function placesOf(
  links: readonly ObservedLink[],
  { lookupKey, capacity }: WorkshopKey,
  readAt: string,
): Places {
  const ours = links.filter(
    (link) => link.metadata[WORKSHOP_METADATA_KEY] === lookupKey,
  );
  if (ours.length === 0) throw new Unknown('link-missing');
  let count = 0;
  for (const link of ours) {
    if (!Number.isSafeInteger(link.count) || link.count < 0) {
      throw new Unknown('malformed');
    }
    count += link.count;
  }
  if (!Number.isSafeInteger(count) || !Number.isSafeInteger(capacity)) {
    throw new Unknown('malformed');
  }
  return {
    kind: 'known',
    limit: capacity,
    count,
    left: Math.max(0, capacity - count),
    soldOut: count >= capacity,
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
    options.log({
      event: 'availability',
      outcome: 'unknown',
      reason: reasonFor(error),
    });
    return UNKNOWN;
  }
}
