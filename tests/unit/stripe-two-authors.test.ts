import { describe, expect, it } from 'vitest';
import { createWorld } from '../../src/payments/fake-checkout/core';
import type { Workshop } from '../../src/lib/content-schema';
import { sync } from '../../src/stripe/apply';
import { desiredFrom } from '../../src/stripe/desired';
import { FakeStripe } from '../../src/stripe/fake';
import { generationOf } from '../../src/stripe/generation';
import type { StripeGateway } from '../../src/stripe/gateway';
import { runCutoffSync } from '../../src/stripe/scheduled';
import {
  BEFORE,
  SITE,
  stateOf,
  testBookingModes,
  testBookingWorkshop,
  workshopInput,
} from './stripe-support';

const KEY = ['sk', 'test', 'twoauthors0001'].join('_');
const MINUTE = 60_000;
const WRITE = /^(create|update|set|deactivate)/;

const zone = workshopInput.earlyBird.deadline.zone;

interface Case {
  readonly name: string;
  readonly testBooking: boolean;
  readonly change: Record<string, unknown>;
  readonly syncAt: Date;
}

const base = [
  { name: 'price 6500 to 7000', change: { price: 7000 }, syncAt: BEFORE },
  { name: 'capacity 50 to 40', change: { capacity: 40 }, syncAt: BEFORE },
  {
    name: 'early deadline moved to 2026-12-21, synced after it',
    change: {
      earlyBird: { price: 5000, deadline: { at: '2026-12-21T12:00:00', zone } },
    },
    syncAt: new Date('2026-12-22T12:00:00Z'),
  },
  {
    name: 'workshop cancelled',
    change: { status: 'cancelled' },
    syncAt: BEFORE,
  },
] as const;

const cases: readonly Case[] = testBookingModes.flatMap((mode) =>
  base.map((c) => ({
    ...c,
    name: `${c.name}, ${mode.name}`,
    testBooking: mode.enabled,
  })),
);

interface Tick {
  readonly file: 'old' | 'new';
  readonly stamped: boolean;
  readonly writes: string[];
  readonly error: string | undefined;
}

const WRITES = [
  'createProduct',
  'updateProduct',
  'createPrice',
  'setPriceActive',
  'createLink',
  'updateLink',
  'createCoupon',
  'deleteCoupon',
  'createPromoCode',
  'setPromoCodeActive',
] as const;

/** The laptop's gateway: after every write it makes, `after` runs. */
function interleaved(fake: FakeStripe, after: () => Promise<void>) {
  const g: Record<string, unknown> = {};
  for (const name of [
    'account',
    'getProduct',
    'listPrices',
    'listLinks',
    'getCoupon',
    'listActivePromoCodes',
    'listPromoCodes',
  ] as const) {
    g[name] = (...args: unknown[]) =>
      (fake[name] as (...a: unknown[]) => unknown)(...args);
  }
  for (const name of WRITES) {
    g[name] = async (...args: unknown[]) => {
      const result = await (fake[name] as (...a: unknown[]) => unknown).apply(
        fake,
        args,
      );
      await after();
      return result;
    };
  }
  Object.defineProperty(g, 'writeCalls', { get: () => fake.writeCalls });
  return g as unknown as StripeGateway;
}

const activeByTier = (fake: FakeStripe) => {
  const found: Record<string, string[]> = { early: [], standard: [] };
  for (const link of fake.state.links.values()) {
    if (link.active) found[link.metadata.tier ?? 'standard']?.push(link.id);
  }
  return found;
};

async function run(
  change: Record<string, unknown>,
  syncAt: Date,
  testBooking: boolean,
) {
  const before = testBookingWorkshop(testBooking);
  const after = testBookingWorkshop(testBooking, change);
  const world = await createWorld(before, SITE, BEFORE);
  const fake = world.stripe;
  const newStamp = await generationOf(after, SITE);
  const ticks: Tick[] = [];

  const tick = async (file: 'old' | 'new', workshop: Workshop, at: Date) => {
    const mark = fake.calls.length;
    let error: string | undefined;
    try {
      await runCutoffSync({
        key: KEY,
        environment: 'development',
        now: at,
        workshops: [workshop],
        siteUrl: SITE,
        createGateway: () => fake,
      });
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    ticks.push({
      file,
      stamped: [...fake.state.products.values()][0]?.generation === newStamp,
      writes: fake.calls.slice(mark).filter((c) => WRITE.test(c)),
      error,
    });
  };
  const bothWorkers = async () => {
    await tick('old', before, syncAt);
    await tick('new', after, syncAt);
  };

  await bothWorkers();
  const desired = {
    ...desiredFrom(after, SITE, syncAt),
    generation: newStamp,
  };
  await sync(interleaved(fake, bothWorkers), desired);
  const baked = activeByTier(fake);
  await tick('new', after, new Date(syncAt.getTime() + MINUTE));
  await tick('new', after, new Date(syncAt.getTime() + 2 * MINUTE));

  const reference = await createWorld(before, SITE, BEFORE);
  await sync(reference.stripe, desired);
  for (let i = 1; i <= 2; i += 1) {
    await runCutoffSync({
      key: KEY,
      environment: 'development',
      now: new Date(syncAt.getTime() + i * MINUTE),
      workshops: [after],
      siteUrl: SITE,
      createGateway: () => reference.stripe,
    });
  }
  return { fake, ticks, baked, reference: reference.stripe };
}

describe.each(cases)('$name', ({ change, syncAt, testBooking }) => {
  it('leaves the links the page was built with live, however the Worker ticks fall', async () => {
    const { fake, baked } = await run(change, syncAt, testBooking);
    expect(activeByTier(fake)).toEqual(baked);
  });

  it('a Worker holding the old file writes nothing, before or after the stamp', async () => {
    const { ticks } = await run(change, syncAt, testBooking);
    const old = ticks.filter((t) => t.file === 'old');
    expect(old.some((t) => !t.stamped)).toBe(true);
    expect(old.some((t) => t.stamped)).toBe(true);
    expect(old.flatMap((t) => t.writes)).toEqual([]);
    for (const t of old.filter((t) => t.stamped)) {
      expect(t.error).toMatch(/stale bundle/);
    }
  });

  it('a Worker never creates a product, price or link, with either file', async () => {
    const { ticks } = await run(change, syncAt, testBooking);
    expect(
      ticks.flatMap((t) => t.writes).filter((w) => w.startsWith('create')),
    ).toEqual([]);
  });

  it('ends where a fresh laptop sync of the new file ends', async () => {
    const { fake, reference } = await run(change, syncAt, testBooking);
    expect(stateOf(fake)).toEqual(stateOf(reference));
  });
});
