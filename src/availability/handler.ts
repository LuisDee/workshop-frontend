import type { Workshop } from '../lib/content-schema';
import { createLinkReader } from './index';
import { readPlaces } from './read';
import { TIMEOUT_MS } from './real';
import type { Failure, LinkReader, Places } from './types';

export const CACHE_SECONDS = 30;

export interface HandlerDeps {
  readonly findWorkshop: (slug: string) => Promise<Workshop | undefined>;
  readonly offline: boolean;
  readonly key: string | undefined;
  readonly log: (line: Record<string, unknown>) => void;
  readonly now?: (() => Date) | undefined;
  readonly makeReader?: typeof createLinkReader | undefined;
}

export interface HandlerContext {
  readonly params: { slug?: string | undefined };
  readonly cache: { set: (options: false | { maxAge: number }) => void };
}

export function createAvailabilityHandler(deps: HandlerDeps) {
  const now = deps.now ?? (() => new Date());
  const makeReader = deps.makeReader ?? createLinkReader;

  const unknown = (context: HandlerContext, reason: Failure): Response => {
    context.cache.set(false);
    deps.log({ event: 'availability', outcome: 'unknown', reason });
    return Response.json({ kind: 'unknown' } satisfies Places);
  };

  return async (context: HandlerContext): Promise<Response> => {
    try {
      const workshop = await deps.findWorkshop(context.params.slug ?? '');
      if (workshop === undefined) return unknown(context, 'unknown-workshop');
      const reader: LinkReader | undefined = await makeReader({
        offline: deps.offline,
        key: deps.key,
        workshop,
      });
      if (reader === undefined) return unknown(context, 'no-key');
      const places = await readPlaces(
        reader,
        { lookupKey: workshop.stripeLookupKey, capacity: workshop.capacity },
        {
          timeoutMs: TIMEOUT_MS,
          now,
          log: deps.log,
        },
      );
      if (places.kind === 'unknown') {
        context.cache.set(false);
      } else {
        context.cache.set({ maxAge: CACHE_SECONDS });
      }
      return Response.json(places);
    } catch {
      return unknown(context, 'internal');
    }
  };
}
