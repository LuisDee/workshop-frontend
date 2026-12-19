// The early link has no expiry in Stripe. It closes only when a sync runs with
// now past the deadline. The Worker runs that sync every minute (task 6.19).
import { describe, expect, it } from 'vitest';
import { priceAt } from '../../src/lib/price';
import type { Workshop } from '../../src/lib/content-schema';
import {
  createWorld,
  open,
  submit,
} from '../../src/payments/fake-checkout/core';
import type { Charge, World } from '../../src/payments/fake-checkout/types';
import { runCutoffSync } from '../../src/stripe/scheduled';
import { SITE, workshopWith } from './stripe-support';

const MINUTE = 60_000;

// A deadline that falls inside a minute, so the window has a real width: 23:30:30.
const workshop = workshopWith({
  earlyBird: {
    price: 5000,
    deadline: { at: '2026-12-31T23:30:30', zone: 'America/Los_Angeles' },
  },
});
const DEADLINE = new Date((workshop.earlyBird?.deadline.epoch ?? 0) * 1000);
const NEXT_TICK = new Date(
  Math.ceil((DEADLINE.getTime() + 1) / MINUTE) * MINUTE,
);

interface Press {
  readonly at: Date;
  readonly charge: Charge | undefined;
}

/** Presses pay on the early link at `at`; returns the charge, if the checkout took one. */
function pressEarly(world: World, at: Date): Press {
  const screen = open(world, 'success', 'early');
  if (screen.kind !== 'pay') return { at, charge: undefined };
  submit(world, screen.sessionId, 'success');
  return {
    at,
    charge: world.charges.find((c) => c.sessionId === screen.sessionId),
  };
}

/**
 * Charges taken on the early link after the deadline. Task 6.17 records these
 * for the owner, who decides on refunds. Needs the press times, because a
 * charge does not carry one.
 */
export function earlyChargesPastDeadline(
  shop: Pick<Workshop, 'price' | 'currency' | 'earlyBird'>,
  presses: readonly Press[],
): Charge[] {
  return presses.flatMap(({ at, charge }) =>
    charge?.tier === 'early' && priceAt(shop, at).tier !== 'early'
      ? [charge]
      : [],
  );
}

const tick = (world: World, now: Date) =>
  runCutoffSync({
    key: ['sk', 'test', 'earlyaftercutoff01'].join('_'),
    environment: 'development',
    now,
    workshops: [workshop],
    siteUrl: SITE,
    createGateway: () => world.stripe,
  });

describe('the early price after the cut-off', () => {
  it('no press after the first tick past the deadline is charged the early price', async () => {
    const world = await createWorld(
      workshop,
      SITE,
      new Date(DEADLINE.getTime() - 10 * MINUTE),
    );
    await tick(world, NEXT_TICK);
    const presses = [
      pressEarly(world, new Date(NEXT_TICK.getTime() + 1_000)),
      pressEarly(world, new Date(NEXT_TICK.getTime() + 30_000)),
    ];
    expect(presses.map((p) => p.charge)).toEqual([undefined, undefined]);
    expect(world.charges.filter((c) => c.amount < workshop.price)).toEqual([]);
  });

  it('documented window: a press between the deadline and the next tick is charged the early price, and flagged', async () => {
    const world = await createWorld(
      workshop,
      SITE,
      new Date(DEADLINE.getTime() - 10 * MINUTE),
    );
    const inWindow = new Date(DEADLINE.getTime() + 1_000);
    expect(inWindow.getTime()).toBeLessThan(NEXT_TICK.getTime());
    const presses = [pressEarly(world, inWindow)];
    await tick(world, NEXT_TICK);
    presses.push(pressEarly(world, new Date(NEXT_TICK.getTime() + 1_000)));

    expect(presses[0]?.charge?.amount).toBe(5000);
    expect(presses[1]?.charge).toBeUndefined();
    const flagged = earlyChargesPastDeadline(workshop, presses);
    expect(flagged.map((c) => c.amount)).toEqual([5000]);
    expect(
      earlyChargesPastDeadline(workshop, [
        {
          at: new Date(DEADLINE.getTime() - 1_000),
          charge: presses[0]?.charge,
        },
      ]),
    ).toEqual([]);
  });
});
