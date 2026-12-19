import { describe, expect, it } from 'vitest';
import { createWorld, open } from '../../src/payments/fake-checkout/core';
import type { World } from '../../src/payments/fake-checkout/types';
import { FakeStripe } from '../../src/stripe/fake';
import { runCutoffSync } from '../../src/stripe/scheduled';
import {
  FIRST_LATE_MOMENT,
  LAST_EARLY_MOMENT,
  SITE,
  workshopWith,
} from './stripe-support';

const MINUTE = 60_000;
const KEY = ['sk', 'test', 'scheduledtick0001'].join('_');

const tick = (world: World, now: Date, overrides = {}) =>
  runCutoffSync({
    key: KEY,
    environment: 'development',
    now,
    workshops: [world.workshop],
    siteUrl: SITE,
    createGateway: () => world.stripe,
    ...overrides,
  });

describe('the scheduled cut-off sync, one tick a minute', () => {
  it('after the first tick past the deadline no early link opens for payment', async () => {
    const workshop = workshopWith({});
    const start = new Date(LAST_EARLY_MOMENT.getTime() - 5 * MINUTE);
    const world = await createWorld(workshop, SITE, start);
    const firstMinute = Math.ceil(start.getTime() / MINUTE) * MINUTE;
    const firstTickPast =
      (Math.floor(LAST_EARLY_MOMENT.getTime() / MINUTE) + 1) * MINUTE;
    const opened: [string, boolean][] = [];
    for (
      let t = firstMinute;
      t <= LAST_EARLY_MOMENT.getTime() + 4 * MINUTE;
      t += MINUTE
    ) {
      await tick(world, new Date(t));
      opened.push([
        new Date(t).toISOString(),
        open(world, 'success', 'early').kind === 'pay',
      ]);
    }
    expect(opened.map(([at, open]) => [at, open])).toEqual(
      opened.map(([at]) => [at, Date.parse(at) < firstTickPast]),
    );
    expect(opened.some(([, payable]) => payable)).toBe(true);
    expect(opened.some(([, payable]) => !payable)).toBe(true);
    expect(open(world, 'success', 'standard').kind).toBe('pay');
  });

  it('the first tick past the deadline reports the writes that close the early link', async () => {
    const world = await createWorld(workshopWith({}), SITE, LAST_EARLY_MOMENT);
    const first = await tick(world, FIRST_LATE_MOMENT);
    expect(first.writeCalls).toBeGreaterThan(0);
    expect(open(world, 'success', 'early').kind).not.toBe('pay');
  });

  it('a second tick at the same minute writes nothing', async () => {
    const world = await createWorld(workshopWith({}), SITE, FIRST_LATE_MOMENT);
    await tick(world, FIRST_LATE_MOMENT);
    const again = await tick(world, FIRST_LATE_MOMENT);
    expect(again.writeCalls).toBe(0);
  });

  it('one failing workshop does not stop the others, and the error names it', async () => {
    const world = await createWorld(workshopWith({}), SITE, LAST_EARLY_MOMENT);
    const broken = workshopWith({
      slug: 'broken-day',
      title: 'Broken Day',
      stripeLookupKey: 'broken-day-2027-01-23',
    });
    const gateway = Object.create(world.stripe) as FakeStripe;
    const getProduct = world.stripe.getProduct.bind(world.stripe);
    gateway.getProduct = (id: string) => {
      if (id === 'workshop-broken-day') {
        return Promise.reject(new Error(`boom ${KEY}`));
      }
      return getProduct(id);
    };
    const failure = await tick(world, FIRST_LATE_MOMENT, {
      workshops: [broken, world.workshop],
      createGateway: () => gateway,
    }).catch((error: unknown) => error as Error);
    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toContain('broken-day');
    expect((failure as Error).message).not.toContain(world.workshop.slug);
    expect((failure as Error).message).not.toContain(KEY);
    expect(open(world, 'success', 'early').kind).not.toBe('pay');
    expect(open(world, 'success', 'standard').kind).toBe('pay');
  });

  it('refuses a live key outside production, before any call to Stripe', async () => {
    const world = await createWorld(workshopWith({}), SITE, FIRST_LATE_MOMENT);
    const reads = world.stripe.calls.length;
    const liveKey = ['sk', 'live', 'scheduledtick0002'].join('_');
    const failure = await tick(world, FIRST_LATE_MOMENT, {
      key: liveKey,
    }).catch((error: unknown) => error as Error);
    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toMatch(/secret-key-mode/);
    expect((failure as Error).message).not.toContain('scheduledtick0002');
    expect(world.stripe.calls.length).toBe(reads);
  });

  it('refuses a key that belongs to another account, and a missing key', async () => {
    const world = await createWorld(workshopWith({}), SITE, FIRST_LATE_MOMENT);
    const other = new FakeStripe('acct_other');
    await expect(
      tick(world, FIRST_LATE_MOMENT, { createGateway: () => other }),
    ).rejects.toThrow(/pinned to acct_1UlmcvDGJ9tJxXeB/);
    expect(other.writeCalls).toBe(0);
    await expect(
      tick(world, FIRST_LATE_MOMENT, { key: undefined }),
    ).rejects.toThrow(/STRIPE_SECRET_KEY is missing/);
  });

  it('refuses production until an account is pinned for it', async () => {
    const world = await createWorld(workshopWith({}), SITE, FIRST_LATE_MOMENT);
    await expect(
      tick(world, FIRST_LATE_MOMENT, {
        environment: 'production',
        key: ['sk', 'live', 'scheduledtick0003'].join('_'),
      }),
    ).rejects.toThrow(/no Stripe account is pinned/);
  });
});
