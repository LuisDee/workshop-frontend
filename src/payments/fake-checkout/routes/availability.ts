import type { APIRoute } from 'astro';
import { readPlaces } from '../../../availability/read';
import { TIMEOUT_MS } from '../../../availability/real';
import { findWorld, json } from '../shell';

export const prerender = false;

const log = (line: Record<string, unknown>) => {
  console.log(JSON.stringify(line));
};

export const GET: APIRoute = async (context) => {
  const found = await findWorld(context, context.params.slug);
  if (!found.found) return found.response;
  const { world } = found;
  return json(
    await readPlaces(
      world.stripe,
      {
        lookupKey: world.desired.workshop,
        earlyAllowed: world.desired.tiers.some((t) => t.tier === 'early'),
        earlyPlaces: world.desired.earlyPlaces,
        testCouponId: world.desired.testBooking.couponId,
      },
      {
        timeoutMs: TIMEOUT_MS,
        now: () => new Date(),
        log,
      },
    ),
  );
};
