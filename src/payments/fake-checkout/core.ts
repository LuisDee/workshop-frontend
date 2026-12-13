import { apply, observe } from '../../stripe/apply';
import { desiredFrom, tierOfLink } from '../../stripe/desired';
import { EARLY_ENDED_MESSAGE } from '../../stripe/desired';
import { FakeStripe } from '../../stripe/fake';
import type { ObservedLink, Tier } from '../../stripe/model';
import { plan } from '../../stripe/plan';
import type { Workshop } from '../../lib/content-schema';
import type { CheckoutPath, Price, Screen, World } from './types';

/** The cut-off job: one sync of the workshop file at an instant. */
export async function syncWorld(world: World, now: Date): Promise<void> {
  world.desired = desiredFrom(world.workshop, world.origin, now);
  await apply(
    world.stripe,
    plan(world.desired, await observe(world.stripe, world.desired)),
  );
}

export async function createWorld(
  workshop: Workshop,
  origin: string,
  now: Date = new Date(),
): Promise<World> {
  const desired = desiredFrom(workshop, origin, now);
  const world: World = {
    stripe: new FakeStripe(),
    workshop,
    origin,
    desired,
    nowOverride: null,
    sessions: new Map(),
    charges: [],
    serial: 0,
  };
  await syncWorld(world, now);
  return world;
}

const newest = (a: ObservedLink, b: ObservedLink) => b.created - a.created;

/** The link a buyer reaches for a tier: the open one, else the latest made. */
export function linkFor(world: World, tier: Tier): ObservedLink | undefined {
  const ours = [...world.stripe.state.links.values()].filter(
    (link) =>
      link.metadata.workshop === world.desired.workshop &&
      tierOfLink(link) === tier,
  );
  return ours.find((link) => link.active) ?? ours.sort(newest)[0];
}

function priceOf(world: World, link: ObservedLink, tier: Tier): Price {
  const price = world.stripe.state.prices.get(link.priceId);
  if (price?.amount == null)
    throw new Error('fake checkout: link has no price');
  return { amount: price.amount, currency: price.currency, tier };
}

export function clock(world: World, realSeconds: number): number {
  return world.nowOverride ?? realSeconds;
}

function soldOut(message: string): Screen {
  return { kind: 'soldOut', message };
}

function newSessionId(world: World): string {
  world.serial += 1;
  return `cs_test_${String(world.serial)}`;
}

function redirectTo(link: ObservedLink, sessionId: string): Screen {
  return {
    kind: 'redirect',
    url: (link.redirectUrl ?? '/').replace('{CHECKOUT_SESSION_ID}', sessionId),
  };
}

export function open(world: World, path: CheckoutPath, tier: Tier): Screen {
  const link = linkFor(world, tier);
  if (link === undefined) return soldOut(EARLY_ENDED_MESSAGE);
  if (!link.active) return soldOut(link.inactiveMessage ?? '');
  const id = newSessionId(world);
  if (path === 'expired') {
    world.sessions.set(id, { id, linkId: link.id, state: 'expired' });
    return { kind: 'expired' };
  }
  world.sessions.set(id, { id, linkId: link.id, state: 'open' });
  return {
    kind: 'pay',
    sessionId: id,
    title: world.desired.product.name,
    ...priceOf(world, link, tier),
  };
}

export function submit(
  world: World,
  sessionId: string,
  path: CheckoutPath,
): Screen {
  const session = world.sessions.get(sessionId);
  const link =
    session === undefined
      ? undefined
      : world.stripe.state.links.get(session.linkId);
  if (session === undefined || link === undefined) return { kind: 'expired' };
  if (session.state === 'paid') return redirectTo(link, sessionId);
  if (!link.active) return soldOut(link.inactiveMessage ?? '');
  if (session.state !== 'open') return { kind: 'expired' };
  if (path === 'expired') {
    world.sessions.set(sessionId, { ...session, state: 'expired' });
    return { kind: 'expired' };
  }
  const price = priceOf(world, link, tierOfLink(link));
  if (path === 'decline') {
    return {
      kind: 'declined',
      sessionId,
      title: world.desired.product.name,
      ...price,
    };
  }
  world.stripe.sell(link.id, 1);
  world.charges.push({ sessionId, ...price });
  world.sessions.set(sessionId, { ...session, state: 'paid' });
  return redirectTo(link, sessionId);
}

/** Buyers who already paid on one link, outside any browser the test drives. */
export function sell(world: World, places: number, tier: Tier): void {
  const link = linkFor(world, tier);
  if (link === undefined) throw new Error(`fake checkout: no ${tier} link`);
  world.stripe.sell(link.id, places);
}

export function snapshot(world: World, now: number) {
  const link = (tier: Tier) => {
    const found = linkFor(world, tier);
    return found === undefined
      ? undefined
      : { limit: found.limit, count: found.count, active: found.active };
  };
  const links = { early: link('early'), standard: link('standard') };
  const sold = [...world.stripe.state.links.values()]
    .filter((l) => l.metadata.workshop === world.desired.workshop)
    .reduce((sum, l) => sum + l.count, 0);
  const capacity = world.desired.capacity;
  return {
    places: { capacity, sold, left: Math.max(0, capacity - sold) },
    links,
    sessions: [...world.sessions.values()],
    charges: world.charges,
    now,
  };
}
