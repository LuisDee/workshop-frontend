import { scrubKeys } from '../env/guard';
import type { Workshop } from '../lib/content-schema';
import { priceAt } from '../lib/price';
import { isSelling, saleStateOf } from '../lib/sale-state';
import {
  KeyRefused,
  guardKey,
  type RawEnv,
  type RefusedRule,
} from '../stripe/guarded';
import { readTargetFrom } from '../stripe/desired';
import { createLinkReader } from './index';
import { readPlaces } from './read';
import { TIMEOUT_MS } from './real';
import type { Failure, LinkReader, Places } from './types';

export const CACHE_SECONDS = 30;

export interface HandlerDeps {
  readonly findWorkshop: (slug: string) => Promise<Workshop | undefined>;
  readonly offline: boolean;
  readonly key: string | undefined;
  readonly env?: RawEnv | undefined;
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

  const refused = (
    context: HandlerContext,
    message: string,
    rule: RefusedRule,
  ): Response => {
    const why = scrubKeys(message, deps.key);
    context.cache.set(false);
    deps.log({
      event: 'availability',
      outcome: 'unknown',
      reason: 'refused',
      rule,
      message: why,
    });
    return Response.json({ kind: 'unknown', reason: 'refused', rule });
  };

  return async (context: HandlerContext): Promise<Response> => {
    try {
      const workshop = await deps.findWorkshop(context.params.slug ?? '');
      if (workshop === undefined) return unknown(context, 'unknown-workshop');
      const at = now();
      if (!isSelling(saleStateOf(workshop, at))) {
        context.cache.set({ maxAge: CACHE_SECONDS });
        return Response.json({
          kind: 'closed',
          readAt: at.toISOString(),
        } satisfies Places);
      }
      const reader: LinkReader | undefined = await makeReader({
        offline: deps.offline,
        key: deps.key,
        env: deps.env ?? {},
        workshop,
        now: at,
      });
      if (reader === undefined) {
        const guard =
          deps.env === undefined
            ? undefined
            : guardKey({ ...deps.env, STRIPE_SECRET_KEY: deps.key });
        return guard !== undefined && !guard.ok
          ? refused(context, guard.message, guard.rule)
          : unknown(context, 'no-key');
      }
      const places = await readPlaces(
        reader,
        {
          lookupKey: workshop.stripeLookupKey,
          earlyAllowed: priceAt(workshop, at).tier === 'early',
          earlyPlaces: workshop.earlyBird?.places,
          testCouponId: readTargetFrom(workshop).testBooking.couponId,
        },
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
    } catch (error) {
      if (error instanceof KeyRefused)
        return refused(context, error.message, error.rule);
      return unknown(context, 'internal');
    }
  };
}
