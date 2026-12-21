import { describe, expect, it } from 'vitest';
import { sync } from '../../src/stripe/apply';
import { desiredFrom, roleOfLink } from '../../src/stripe/desired';
import { FakeStripe } from '../../src/stripe/fake';
import type { StripeGateway } from '../../src/stripe/gateway';
import {
  AFTER,
  BEFORE,
  SITE,
  committedPlaces,
  testBookingModes,
  testBookingWorkshop,
} from './stripe-support';

// Each call waits `ticks` microtasks before it reaches the fake, the way a
// network call would let another process run.
function slow(fake: FakeStripe, ticks: () => number): StripeGateway {
  const yieldTicks = async () => {
    for (let i = ticks(); i > 0; i -= 1) await Promise.resolve();
  };
  const g = {} as Record<string, unknown>;
  for (const name of [
    'account',
    'getProduct',
    'createProduct',
    'updateProduct',
    'listPrices',
    'createPrice',
    'setPriceActive',
    'listLinks',
    'createLink',
    'updateLink',
    'getCoupon',
    'createCoupon',
    'deleteCoupon',
    'listActivePromoCodes',
    'listPromoCodes',
    'createPromoCode',
    'setPromoCodeActive',
  ] as const) {
    g[name] = async (...args: unknown[]) => {
      await yieldTicks();
      return (fake[name] as (...a: unknown[]) => unknown).apply(fake, args);
    };
  }
  Object.defineProperty(g, 'writeCalls', { get: () => fake.writeCalls });
  return g as unknown as StripeGateway;
}

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const CAPACITY = 5;
describe.each(testBookingModes)('$name', ({ enabled }) => {
  const workshop = testBookingWorkshop(enabled, { capacity: CAPACITY });
  const before = desiredFrom(workshop, SITE, BEFORE);
  const after = desiredFrom(workshop, SITE, AFTER);

  describe('two sync runs at once, one each side of the cut-off', () => {
    it('never leaves more sellable places than capacity', async () => {
      let worst = { seed: -1, committed: 0 };
      for (let seed = 0; seed < 3000; seed += 1) {
        const fake = new FakeStripe();
        await sync(fake, before);
        const r = rng(seed);
        const a = slow(fake, () => Math.floor(r() * 40));
        const b = slow(fake, () => Math.floor(r() * 40));
        await Promise.all([sync(a, before), sync(b, after)]);
        const committed = committedPlaces(fake);
        if (committed > worst.committed) worst = { seed, committed };
      }
      console.log('worst case', worst, 'capacity', CAPACITY);
      expect(worst.committed).toBeLessThanOrEqual(CAPACITY);
    });
  });

  // Buyers pay while the two runs are in flight: a sale is a place taken on an
  // active link that still has room, as Stripe allows.
  async function buyers(fake: FakeStripe, r: () => number, rounds: number) {
    for (let i = 0; i < rounds; i += 1) {
      for (let t = Math.floor(r() * 30); t > 0; t -= 1) await Promise.resolve();
      const open = [...fake.state.links.values()].filter(
        (l) => l.active && (l.limit ?? Infinity) > l.count,
      );
      const link = open[Math.floor(r() * open.length)];
      if (link !== undefined) fake.sell(link.id, 1);
    }
  }

  const sold = (fake: FakeStripe) =>
    [...fake.state.links.values()].reduce((sum, l) => sum + l.count, 0);

  describe('two sync runs at once, same clock, buyers paying meanwhile', () => {
    it('never sells or opens more than capacity', async () => {
      let worst = { seed: -1, committed: 0, sold: 0 };
      for (let seed = 0; seed < 3000; seed += 1) {
        const fake = new FakeStripe();
        await sync(fake, before);
        const r = rng(seed);
        const standard = [...fake.state.links.values()].find(
          (l) => roleOfLink(l) === 'standard',
        );
        if (standard === undefined) throw new Error('no standard link');
        fake.sell(standard.id, 1);
        const a = slow(fake, () => Math.floor(r() * 40));
        const b = slow(fake, () => Math.floor(r() * 40));
        await Promise.all([
          sync(a, before),
          sync(b, before),
          buyers(fake, r, 3),
        ]);
        const committed = committedPlaces(fake);
        if (committed > worst.committed)
          worst = { seed, committed, sold: sold(fake) };
      }
      console.log('same clock worst case', worst, 'capacity', CAPACITY);
      expect(worst.committed).toBeLessThanOrEqual(CAPACITY);
    });
  });

  function rngOf(seed: number) {
    let s = seed >>> 0;
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 2 ** 32;
    };
  }

  describe('a pre-cut-off run and a post-cut-off run at once, first failing seed', () => {
    it('never oversells', async () => {
      const w = testBookingWorkshop(enabled, { capacity: 5 });
      let fake = new FakeStripe();
      for (let seed = 0; seed < 3000; seed += 1) {
        fake = new FakeStripe();
        await sync(fake, desiredFrom(w, SITE, BEFORE));
        const r = rngOf(seed);
        const a = slow(fake, () => Math.floor(r() * 40));
        const b = slow(fake, () => Math.floor(r() * 40));
        await Promise.all([
          sync(a, desiredFrom(w, SITE, BEFORE)),
          sync(b, desiredFrom(w, SITE, AFTER)),
        ]);
        if (committedPlaces(fake) > 5) break;
      }
      expect(committedPlaces(fake)).toBeLessThanOrEqual(5);
    });
  });
});
