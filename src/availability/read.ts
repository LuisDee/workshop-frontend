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

function chooseLink(links: readonly ObservedLink[], lookupKey: string) {
  const ours = links.filter(
    (link) => link.metadata[WORKSHOP_METADATA_KEY] === lookupKey,
  );
  const open = ours.filter((link) => link.active);
  const [onlyOpen, ...moreOpen] = open;
  if (onlyOpen !== undefined) {
    if (moreOpen.length > 0) throw new Unknown('link-ambiguous');
    return onlyOpen;
  }
  const full = ours.filter(
    (link) =>
      link.limit !== null &&
      Number.isSafeInteger(link.limit) &&
      Number.isSafeInteger(link.count) &&
      link.count >= link.limit,
  );
  const [onlyFull, ...moreFull] = full;
  if (onlyFull === undefined) {
    if (ours.length === 0) throw new Unknown('link-missing');
    return undefined;
  }
  if (moreFull.length > 0) throw new Unknown('link-ambiguous');
  return onlyFull;
}

function placesOf(
  links: readonly ObservedLink[],
  lookupKey: string,
  readAt: string,
): Places {
  const chosen = chooseLink(links, lookupKey);
  if (chosen === undefined) return { kind: 'closed', readAt };
  const { limit, count } = chosen;
  if (
    limit === null ||
    !Number.isSafeInteger(limit) ||
    limit <= 0 ||
    !Number.isSafeInteger(count) ||
    count < 0
  ) {
    throw new Unknown('malformed');
  }
  return {
    kind: 'known',
    limit,
    count,
    left: Math.max(0, limit - count),
    soldOut: count >= limit,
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
  lookupKey: string,
  options: ReadOptions,
): Promise<Places> {
  try {
    const links = await raced(
      Promise.resolve().then(() => reader.listLinks()),
      options.timeoutMs,
    );
    const places = placesOf(links, lookupKey, options.now().toISOString());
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
