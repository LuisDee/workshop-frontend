import { test, fc } from '@fast-check/vitest';
import { describe, expect, it } from 'vitest';
import {
  amountAt,
  createWorld,
  linkOf,
  open,
  sell,
  submit,
} from '../../src/payments/fake-checkout/core';
import type {
  CheckoutPath,
  Screen,
  World,
} from '../../src/payments/fake-checkout/types';
import { SITE, workshopWith } from './stripe-support';

const withCapacity = (capacity: number) => workshopWith({ capacity });
const world = (capacity = 50) => createWorld(withCapacity(capacity), SITE);

function sessionOf(screen: Screen): string {
  if (screen.kind !== 'pay')
    throw new Error(`expected pay, got ${screen.kind}`);
  return screen.sessionId;
}

interface Step {
  readonly path: CheckoutPath;
  readonly pick: number;
}

function play(w: World, steps: readonly Step[]): void {
  const opened: string[] = [];
  for (const { path, pick } of steps) {
    const target = opened[pick % Math.max(opened.length, 1)];
    if (target === undefined || pick % 2 === 0) {
      const screen = open(w, path, 0);
      if (screen.kind === 'pay') opened.push(screen.sessionId);
    } else {
      submit(w, target, path, 0);
    }
  }
}

describe('the price at the moment of payment', () => {
  it('is the early price one second before the deadline and standard at it', async () => {
    const { desired } = await world();
    const deadline = desired.earlyBird?.redeemBy ?? 0;
    expect(amountAt(desired, deadline - 1)).toEqual({
      amount: 5000,
      currency: 'usd',
      tier: 'early',
    });
    expect(amountAt(desired, deadline)).toEqual({
      amount: 6500,
      currency: 'usd',
      tier: 'standard',
    });
  });

  test.prop([fc.integer({ min: 0, max: 4_000_000_000 })])(
    'is never above standard and never below the early price',
    async (now) => {
      const { desired } = await world();
      const { amount } = amountAt(desired, now);
      expect(amount).toBeGreaterThanOrEqual(5000);
      expect(amount).toBeLessThanOrEqual(6500);
    },
  );

  it('charges standard after the deadline for a page loaded before it', async () => {
    const w = await world();
    const deadline = w.desired.earlyBird?.redeemBy ?? 0;
    const page = open(w, 'success', deadline - 10);
    expect(page).toMatchObject({ kind: 'pay', amount: 5000, tier: 'early' });
    const done = submit(w, sessionOf(page), 'success', deadline + 10);
    expect(done.kind).toBe('redirect');
    expect(w.charges).toEqual([
      {
        sessionId: sessionOf(page),
        amount: 6500,
        currency: 'usd',
        tier: 'standard',
      },
    ]);
  });
});

describe('the link is the only place counter', () => {
  it('sells the last place once and tells the second payer the link is inactive', async () => {
    const w = await world(1);
    const first = sessionOf(open(w, 'success', 0));
    const second = sessionOf(open(w, 'success', 0));
    expect(submit(w, first, 'success', 0).kind).toBe('redirect');
    expect(submit(w, second, 'success', 0)).toEqual({
      kind: 'soldOut',
      message: linkOf(w).inactiveMessage,
    });
    expect(w.charges).toHaveLength(1);
    expect(open(w, 'success', 0).kind).toBe('soldOut');
  });

  it('shows the inactive message from the sync desired state', async () => {
    const w = await world(1);
    sell(w, 1);
    expect(open(w, 'success', 0)).toEqual({
      kind: 'soldOut',
      message: w.desired.link.inactiveMessage,
    });
  });

  test.prop([
    fc.array(
      fc.record({
        path: fc.constantFrom('success', 'decline', 'expired' as const),
        pick: fc.nat(5),
      }),
      { maxLength: 30 },
    ),
  ])(
    'the link count equals the charges and never passes the limit',
    async (steps) => {
      const w = await world(3);
      play(w, steps);
      const link = linkOf(w);
      expect(link.count).toBe(w.charges.length);
      expect(link.count).toBeLessThanOrEqual(3);
      expect(link.active).toBe(link.count < 3);
    },
  );
});

describe('the other paths', () => {
  it('a declined card charges nothing and offers the form again', async () => {
    const w = await world();
    const id = sessionOf(open(w, 'success', 0));
    expect(submit(w, id, 'decline', 0)).toMatchObject({
      kind: 'declined',
      sessionId: id,
      amount: 5000,
    });
    expect(w.charges).toEqual([]);
    expect(linkOf(w).count).toBe(0);
    expect(submit(w, id, 'success', 0).kind).toBe('redirect');
  });

  it('an expired session shows no form and cannot be paid', async () => {
    const w = await world();
    expect(open(w, 'expired', 0)).toEqual({ kind: 'expired' });
    expect(submit(w, 'cs_test_1', 'success', 0)).toEqual({ kind: 'expired' });
    expect(submit(w, 'cs_unknown', 'success', 0)).toEqual({ kind: 'expired' });
    expect(w.charges).toEqual([]);
  });

  it('success lands on the redirect URL of the link with the real session id', async () => {
    const w = await world();
    const id = sessionOf(open(w, 'success', 0));
    expect(submit(w, id, 'success', 0)).toEqual({
      kind: 'redirect',
      url: `${SITE}/thanks/?session_id=${id}`,
    });
  });

  it('paying a paid session again charges nothing more', async () => {
    const w = await world();
    const id = sessionOf(open(w, 'success', 0));
    submit(w, id, 'success', 0);
    submit(w, id, 'success', 0);
    expect(w.charges).toHaveLength(1);
    expect(linkOf(w).count).toBe(1);
  });
});
