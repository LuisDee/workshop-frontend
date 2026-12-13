import { apply, observe } from '../../stripe/apply';
import { desiredFrom } from '../../stripe/desired';
import { FakeStripe } from '../../stripe/fake';
import type { Desired, ObservedLink } from '../../stripe/model';
import { plan } from '../../stripe/plan';
import type { Workshop } from '../../lib/content-schema';
import type { CheckoutPath, Price, Screen, World } from './types';

export async function createWorld(
  workshop: Workshop,
  origin: string,
): Promise<World> {
  const stripe = new FakeStripe();
  const desired = desiredFrom(workshop, origin);
  await apply(stripe, plan(desired, await observe(stripe, desired)));
  const { links } = await observe(stripe, desired);
  const link = links[0];
  if (link === undefined) throw new Error('fake checkout: no link was made');
  return {
    stripe,
    linkId: link.id,
    desired,
    nowOverride: null,
    sessions: new Map(),
    charges: [],
    serial: 0,
  };
}

export function amountAt(desired: Desired, now: number): Price {
  const { amount, currency } = desired.price;
  const early = desired.earlyBird;
  if (early !== undefined && now < early.redeemBy) {
    return {
      amount: amount - early.amountOff,
      currency,
      tier: 'early',
    };
  }
  return { amount, currency, tier: 'standard' };
}

export function clock(world: World, realSeconds: number): number {
  return world.nowOverride ?? realSeconds;
}

export function linkOf(world: World): ObservedLink {
  const link = world.stripe.state.links.get(world.linkId);
  if (link === undefined) throw new Error('fake checkout: the link is gone');
  return link;
}

function soldOut(world: World): Screen {
  return { kind: 'soldOut', message: linkOf(world).inactiveMessage ?? '' };
}

function newSessionId(world: World): string {
  world.serial += 1;
  return `cs_test_${String(world.serial)}`;
}

function redirectTo(world: World, sessionId: string): Screen {
  const url = linkOf(world).redirectUrl ?? '/';
  return {
    kind: 'redirect',
    url: url.replace('{CHECKOUT_SESSION_ID}', sessionId),
  };
}

export function open(world: World, path: CheckoutPath, now: number): Screen {
  if (!linkOf(world).active) return soldOut(world);
  const id = newSessionId(world);
  if (path === 'expired') {
    world.sessions.set(id, { id, state: 'expired' });
    return { kind: 'expired' };
  }
  world.sessions.set(id, { id, state: 'open' });
  return {
    kind: 'pay',
    sessionId: id,
    title: world.desired.product.name,
    ...amountAt(world.desired, now),
  };
}

export function submit(
  world: World,
  sessionId: string,
  path: CheckoutPath,
  now: number,
): Screen {
  const session = world.sessions.get(sessionId);
  if (session?.state === 'paid') return redirectTo(world, sessionId);
  if (!linkOf(world).active) return soldOut(world);
  if (session?.state !== 'open') return { kind: 'expired' };
  if (path === 'expired') {
    world.sessions.set(sessionId, { id: sessionId, state: 'expired' });
    return { kind: 'expired' };
  }
  const price = amountAt(world.desired, now);
  if (path === 'decline') {
    return {
      kind: 'declined',
      sessionId,
      title: world.desired.product.name,
      ...price,
    };
  }
  world.stripe.sell(world.linkId, 1);
  world.charges.push({ sessionId, ...price });
  world.sessions.set(sessionId, { id: sessionId, state: 'paid' });
  return redirectTo(world, sessionId);
}

export function sell(world: World, places: number): void {
  world.stripe.sell(world.linkId, places);
}

export function snapshot(world: World, now: number) {
  const link = linkOf(world);
  return {
    places: { limit: link.limit, count: link.count, active: link.active },
    sessions: [...world.sessions.values()],
    charges: world.charges,
    now,
  };
}
