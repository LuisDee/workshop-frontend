import { describe, expect, it, vi } from 'vitest';
import { createAvailabilityHandler } from '../../src/availability/handler';
import type { LinkReader } from '../../src/availability/types';
import {
  createWorld,
  open,
  submit,
} from '../../src/payments/fake-checkout/core';
import { isSelling, saleStateOf } from '../../src/lib/sale-state';
import { workshopBlockView } from '../../src/lib/workshop-block';
import { unknownPlaces } from '../../src/lib/availability';
import { desiredFrom } from '../../src/stripe/desired';
import { FakeStripe } from '../../src/stripe/fake';
import {
  AFTER,
  BEFORE,
  DEADLINE_EPOCH,
  SITE,
  activeLinks,
  sync,
  workshopWith,
} from './stripe-support';

const at = (epochSeconds: number, ms = 0) => new Date(epochSeconds * 1000 + ms);

describe('the sale state at its boundaries', () => {
  const base = workshopWith({});
  const start = base.start.epoch;

  it.each([
    ['on-sale', 'early', at(DEADLINE_EPOCH)],
    ['on-sale', 'on-sale', at(DEADLINE_EPOCH + 1)],
    ['on-sale', 'on-sale', at(start, -1)],
    ['on-sale', 'over', at(start)],
    ['on-sale', 'over', at(start, 1)],
    ['draft', 'draft', at(start, -1)],
    ['draft', 'over', at(start)],
    ['cancelled', 'cancelled', at(start, -1)],
    ['cancelled', 'cancelled', at(start)],
    ['cancelled', 'cancelled', at(start + 86_400)],
    ['past', 'over', BEFORE],
    ['sold-out', 'sold-out', AFTER],
    ['sold-out', 'over', at(start)],
  ] as const)(
    'status %s at the %s boundary gives %s',
    (status, expected, now) => {
      expect(saleStateOf(workshopWith({ status }), now)).toBe(expected);
    },
  );

  it('has no early state without an early-bird price', () => {
    const plain = workshopWith({ earlyBird: undefined });
    expect(saleStateOf(plain, BEFORE)).toBe('on-sale');
  });

  it.each([
    ['early', true],
    ['on-sale', true],
    ['draft', true],
    ['sold-out', false],
    ['cancelled', false],
    ['over', false],
  ] as const)('%s sells: %s', (state, sells) => {
    expect(isSelling(state)).toBe(sells);
  });
});

for (const [label, changes, now] of [
  [
    'status cancelled',
    { status: 'cancelled' },
    new Date('2027-01-05T12:00:00Z'),
  ],
  ['status sold-out', { status: 'sold-out' }, new Date('2027-01-05T12:00:00Z')],
  ['status past', { status: 'past' }, new Date('2027-01-05T12:00:00Z')],
  ['start has passed', { status: 'on-sale' }, new Date('2027-01-24T12:00:00Z')],
] as const) {
  describe(label, () => {
    const workshop = workshopWith(changes);

    it('closes every Stripe link on the first sync and plans nothing on the second', async () => {
      const fake = new FakeStripe();
      await sync(fake, desiredFrom(workshopWith({}), SITE, BEFORE));
      expect(activeLinks(fake)).not.toHaveLength(0);
      const want = desiredFrom(workshop, SITE, now);
      await sync(fake, want);
      expect(activeLinks(fake)).toEqual([]);
      expect(await sync(fake, want)).toEqual([]);
    });

    it('opens no link on a fresh Stripe account either', async () => {
      const fake = new FakeStripe();
      const want = desiredFrom(workshop, SITE, now);
      await sync(fake, want);
      expect(activeLinks(fake)).toEqual([]);
      expect(await sync(fake, want)).toEqual([]);
    });

    it('offers the page no buy link and shows the state in words', () => {
      expect(isSelling(saleStateOf(workshop, now))).toBe(false);
      const { state } = workshopBlockView(workshop, unknownPlaces, now);
      expect(state.text).not.toBe('Limited places');
      expect(state.text).not.toMatch(/places? left/);
    });

    it('answers closed without reading Stripe, cached for 30 seconds', async () => {
      const listLinks = vi.fn(() => Promise.resolve([]));
      const reader: LinkReader = { listLinks };
      const makeReader = vi.fn(() => Promise.resolve(reader));
      const cache: (false | { maxAge: number })[] = [];
      const handle = createAvailabilityHandler({
        findWorkshop: () => Promise.resolve(workshop),
        offline: false,
        key: 'k',
        log: () => undefined,
        now: () => now,
        makeReader,
      });
      const res = await handle({
        params: { slug: workshop.slug },
        cache: { set: (options) => cache.push(options) },
      });
      expect(await res.json()).toEqual({
        kind: 'closed',
        readAt: now.toISOString(),
      });
      expect(listLinks).not.toHaveBeenCalled();
      expect(cache).toEqual([{ maxAge: 30 }]);
    });

    it('takes no money at the fake checkout', async () => {
      const world = await createWorld(workshop, SITE, now);
      for (const tier of ['standard', 'early'] as const) {
        const screen = open(world, 'pay', tier);
        expect(screen.kind).not.toBe('pay');
        if (screen.kind === 'pay') submit(world, screen.sessionId, 'pay');
      }
      expect(world.charges).toEqual([]);
    });
  });
}
