import { test, fc } from '@fast-check/vitest';
import { assert, describe, expect, it } from 'vitest';
import {
  createWorld,
  linkFor,
  open,
  sell,
  snapshot,
  submit,
  syncWorld,
} from '../../src/payments/fake-checkout/core';
import type {
  CheckoutPath,
  Screen,
  World,
} from '../../src/payments/fake-checkout/types';
import { EARLY_ENDED_MESSAGE } from '../../src/stripe/desired';
import type { Tier } from '../../src/stripe/model';
import {
  AFTER,
  BEFORE,
  FIRST_LATE_MOMENT,
  LAST_EARLY_MOMENT,
  SITE,
  workshopWith,
} from './stripe-support';

const world = (capacity = 50, now = BEFORE) =>
  createWorld(workshopWith({ capacity }), SITE, now);

function sessionOf(screen: Screen): string {
  if (screen.kind !== 'pay')
    throw new Error(`expected pay, got ${screen.kind}`);
  return screen.sessionId;
}

const soldOf = (w: World) => snapshot(w, 0).places.sold;

function linksWithinLimits(w: World): boolean {
  return [...w.stripe.state.links.values()].every(
    (link) => link.limit === null || link.count <= link.limit,
  );
}

interface Step {
  readonly tier: Tier;
  readonly path: CheckoutPath;
  readonly pick: number;
  readonly job: boolean;
}

async function play(w: World, steps: readonly Step[]): Promise<void> {
  const opened: string[] = [];
  for (const { tier, path, pick, job } of steps) {
    if (job) {
      await syncWorld(w, BEFORE);
      continue;
    }
    const target = opened[pick % Math.max(opened.length, 1)];
    if (target === undefined || pick % 2 === 0) {
      const screen = open(w, path, tier);
      if (screen.kind === 'pay') opened.push(screen.sessionId);
    } else {
      submit(w, target, path);
    }
  }
}

describe('the price a link charges', () => {
  it('is the early price on the early link and the standard price on the standard link', async () => {
    const w = await world();
    expect(open(w, 'success', 'early')).toMatchObject({
      kind: 'pay',
      amount: 5000,
      currency: 'usd',
      tier: 'early',
    });
    expect(open(w, 'success', 'standard')).toMatchObject({
      kind: 'pay',
      amount: 6500,
      currency: 'usd',
      tier: 'standard',
    });
  });

  it('charges what the link it was opened on charges, and records the tier', async () => {
    const w = await world();
    const early = sessionOf(open(w, 'success', 'early'));
    const standard = sessionOf(open(w, 'success', 'standard'));
    submit(w, early, 'success');
    submit(w, standard, 'success');
    expect(w.charges.map((c) => [c.amount, c.tier])).toEqual([
      [5000, 'early'],
      [6500, 'standard'],
    ]);
  });
});

describe('the cut-off', () => {
  it('keeps the early link open up to the last early second and ends it after', async () => {
    const w = await world(50, LAST_EARLY_MOMENT);
    expect(open(w, 'success', 'early').kind).toBe('pay');
    await syncWorld(w, FIRST_LATE_MOMENT);
    expect(open(w, 'success', 'early')).toEqual({
      kind: 'soldOut',
      message: EARLY_ENDED_MESSAGE,
    });
    expect(open(w, 'success', 'standard')).toMatchObject({
      kind: 'pay',
      amount: 6500,
    });
  });

  it('refuses a buyer whose early session was open when the link ended', async () => {
    const w = await world();
    const id = sessionOf(open(w, 'success', 'early'));
    await syncWorld(w, AFTER);
    expect(submit(w, id, 'success')).toEqual({
      kind: 'soldOut',
      message: EARLY_ENDED_MESSAGE,
    });
    expect(w.charges).toEqual([]);
  });

  it('still takes the early price until the job has run: the stated worst case', async () => {
    const w = await world();
    const id = sessionOf(open(w, 'success', 'early'));
    submit(w, id, 'success');
    expect(w.charges.map((c) => [c.amount, c.tier])).toEqual([[5000, 'early']]);
  });

  it('has no early link at all in a world first synced after the cut-off', async () => {
    const w = await world(50, AFTER);
    expect(linkFor(w, 'early')).toBeUndefined();
    expect(open(w, 'success', 'early')).toEqual({
      kind: 'soldOut',
      message: EARLY_ENDED_MESSAGE,
    });
    expect(open(w, 'success', 'standard').kind).toBe('pay');
  });

  it('gives every place to the standard link once the early link has ended', async () => {
    const w = await world(3);
    await syncWorld(w, AFTER);
    const ids = [1, 2, 3].map(() => sessionOf(open(w, 'success', 'standard')));
    ids.forEach((id) => submit(w, id, 'success'));
    expect(w.charges).toHaveLength(3);
    expect(open(w, 'success', 'standard').kind).toBe('soldOut');
  });
});

describe('one pool of places across both links', () => {
  it('lets the last two places go one to each tier and then refuses everyone', async () => {
    const w = await world(3);
    sell(w, 1, 'early');
    await syncWorld(w, BEFORE);
    const early = sessionOf(open(w, 'success', 'early'));
    const standard = sessionOf(open(w, 'success', 'standard'));
    expect(submit(w, early, 'success').kind).toBe('redirect');
    expect(submit(w, standard, 'success').kind).toBe('redirect');
    expect(soldOf(w)).toBe(3);
    expect(open(w, 'success', 'early').kind).toBe('soldOut');
    expect(open(w, 'success', 'standard').kind).toBe('soldOut');
  });

  it('sells exactly the capacity when every buyer pays and no more', async () => {
    const w = await world(4);
    const sessions = (
      ['early', 'early', 'early', 'standard', 'standard'] as const
    )
      .map((tier) => open(w, 'success', tier))
      .filter((screen) => screen.kind === 'pay')
      .map(sessionOf);
    sessions.forEach((id) => submit(w, id, 'success'));
    expect(soldOf(w)).toBe(4);
    expect(w.charges).toHaveLength(4);
  });

  it('counts a sale on either link against the same capacity', async () => {
    const w = await world(10);
    sell(w, 3, 'early');
    sell(w, 1, 'standard');
    expect(snapshot(w, 0).places).toEqual({ capacity: 10, sold: 4, left: 6 });
  });

  test.prop([
    fc.array(
      fc.record({
        tier: fc.constantFrom<Tier>('early', 'standard'),
        path: fc.constantFrom<CheckoutPath>('success', 'decline', 'expired'),
        pick: fc.nat(5),
        job: fc.boolean(),
      }),
      { maxLength: 40 },
    ),
  ])(
    'never charges more buyers than the capacity, whatever the order',
    async (steps) => {
      const w = await world(3);
      await play(w, steps);
      expect(soldOf(w)).toBe(w.charges.length);
      expect(soldOf(w)).toBeLessThanOrEqual(3);
      expect(linksWithinLimits(w)).toBe(true);
    },
  );
});

describe('the link is the only place counter', () => {
  it('tells the second payer the link is inactive', async () => {
    const w = await world(3);
    sell(w, 1, 'early');
    await syncWorld(w, BEFORE);
    const first = sessionOf(open(w, 'success', 'standard'));
    const second = sessionOf(open(w, 'success', 'standard'));
    expect(submit(w, first, 'success').kind).toBe('redirect');
    expect(submit(w, second, 'success')).toEqual({
      kind: 'soldOut',
      message: linkFor(w, 'standard')?.inactiveMessage,
    });
    expect(w.charges).toHaveLength(1);
  });
});

describe('the other paths', () => {
  it('a declined card charges nothing and offers the form again', async () => {
    const w = await world();
    const id = sessionOf(open(w, 'success', 'early'));
    expect(submit(w, id, 'decline')).toMatchObject({
      kind: 'declined',
      sessionId: id,
      amount: 5000,
    });
    expect(w.charges).toEqual([]);
    expect(snapshot(w, 0).places.sold).toBe(0);
    expect(submit(w, id, 'success').kind).toBe('redirect');
  });

  it('an expired session shows no form and cannot be paid', async () => {
    const w = await world();
    expect(open(w, 'expired', 'early')).toEqual({ kind: 'expired' });
    expect(submit(w, 'cs_test_1', 'success')).toEqual({ kind: 'expired' });
    expect(submit(w, 'cs_unknown', 'success')).toEqual({ kind: 'expired' });
    expect(w.charges).toEqual([]);
  });

  it('success lands on the redirect URL of the link with the real session id', async () => {
    const w = await world();
    const id = sessionOf(open(w, 'success', 'early'));
    expect(submit(w, id, 'success')).toEqual({
      kind: 'redirect',
      url: `${SITE}/thanks/?session_id=${id}`,
    });
  });

  it('paying a paid session again charges nothing more', async () => {
    const w = await world();
    const id = sessionOf(open(w, 'success', 'early'));
    submit(w, id, 'success');
    submit(w, id, 'success');
    expect(w.charges).toHaveLength(1);
    expect(snapshot(w, 0).places.sold).toBe(1);
  });
});

it('refuses a second completed early checkout even with a lagging active flag', async () => {
  const w = await world(2);
  const a = sessionOf(open(w, 'success', 'early'));
  const b = sessionOf(open(w, 'success', 'early'));
  expect(submit(w, a, 'success').kind).toBe('redirect');
  const early = linkFor(w, 'early');
  assert.isDefined(early);
  early.active = true;
  expect(submit(w, b, 'success').kind).toBe('soldOut');
  expect(open(w, 'success', 'early').kind).toBe('soldOut');
  expect(open(w, 'success', 'standard').kind).toBe('pay');
  expect(soldOf(w)).toBe(1);
});

it('rejects a bulk sale beyond the link limit without consuming any places', async () => {
  const w = await world(4);
  expect(() => {
    sell(w, 4, 'early');
  }).toThrow(/limit/);
  expect(soldOf(w)).toBe(0);
});
