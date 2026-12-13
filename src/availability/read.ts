import { WORKSHOP_METADATA_KEY } from '../stripe/desired';
import { StripePermissionDenied } from '../stripe/gateway';
import type { ObservedLink } from '../stripe/model';
import type { Failure, LinkReader, Places } from './types';

export interface ReadOptions {
  readonly timeoutMs: number;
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

function placesOf(links: readonly ObservedLink[], lookupKey: string): Places {
  const ours = links.filter(
    (link) => link.active && link.metadata[WORKSHOP_METADATA_KEY] === lookupKey,
  );
  const [link, ...rest] = ours;
  if (link === undefined) throw new Unknown('link-missing');
  if (rest.length > 0) throw new Unknown('link-ambiguous');
  const { limit, count } = link;
  if (
    limit === null ||
    !Number.isSafeInteger(limit) ||
    limit <= 0 ||
    !Number.isSafeInteger(count) ||
    count < 0
  ) {
    throw new Unknown('malformed');
  }
  return { kind: 'known', limit, count };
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
    const places = placesOf(links, lookupKey);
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
