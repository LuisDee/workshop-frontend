import { describe, expect, it } from 'vitest';
import { readPlaces } from '../../src/availability/read';
import {
  availabilityLine,
  availabilityText,
} from '../../src/lib/availability-line';
import { observe, sync } from '../../src/stripe/apply';
import { desiredFrom } from '../../src/stripe/desired';
import { FakeStripe } from '../../src/stripe/fake';
import {
  AFTER,
  BEFORE,
  committedPlaces,
  SITE,
  stateOf,
  workshopInput,
  workshopWith,
} from './stripe-support';

const CAPACITY = 50;
const workshop = workshopWith({});
const before = desiredFrom(workshop, SITE, BEFORE);
const after = desiredFrom(workshop, SITE, AFTER);

async function started(early: number) {
  const fake = new FakeStripe();
  await sync(fake, before);
  const link = [...fake.state.links.values()].find(
    (l) => l.metadata.tier === 'early',
  );
  if (link === undefined) throw new Error('no early link');
  if (early > 0) fake.sell(link.id, early);
  await sync(fake, before);
  return fake;
}

async function pageText(fake: FakeStripe) {
  const now = new Date();
  const places = await readPlaces(
    fake,
    { lookupKey: workshop.stripeLookupKey },
    { timeoutMs: 1000, now: () => now, log: () => undefined },
  );
  return availabilityText(
    availabilityLine({ places, fetchedAt: now.getTime() }, now.getTime()),
  );
}

const sold = (fake: FakeStripe) =>
  [...fake.state.links.values()].reduce((s, l) => s + l.count, 0);

describe('the cut-off sync, stopped at every write', () => {
  it.each([0, 10, 49])(
    'with %i early sales: the page says the true places or "Limited places", and a rerun reaches the uncrashed state',
    async (early) => {
      const reference = await started(early);
      const writes = reference.writeCalls;
      await sync(reference, after);
      const total = reference.writeCalls - writes;
      expect(total).toBeGreaterThan(0);
      for (let stop = 0; stop <= total; stop += 1) {
        const fake = await started(early);
        fake.crashAfter(stop);
        await sync(fake, after).catch(() => undefined);
        const left = CAPACITY - sold(fake);
        const true_ =
          left === 0
            ? 'Sold out'
            : left === 1
              ? '1 place left'
              : `${String(left)} places left`;
        expect([true_, 'Limited places']).toContain(await pageText(fake));
        fake.crashAfter(Infinity);
        await sync(fake, after);
        expect(stateOf(fake)).toEqual(stateOf(reference));
        expect(await pageText(fake)).toBe(true_);
      }
    },
  );

  it('writes nothing when the cut-off sync runs a second time', async () => {
    const fake = await started(10);
    await sync(fake, after);
    const writes = fake.writeCalls;
    await sync(fake, after);
    expect(fake.writeCalls).toBe(writes);
  });
});

describe('the early link, once retired', () => {
  it('stays closed when a run with an old clock syncs', async () => {
    const fake = await started(10);
    await sync(fake, after);
    await sync(fake, before);
    const early = [...fake.state.links.values()].filter(
      (l) => l.metadata.tier === 'early',
    );
    expect(early.every((l) => !l.active)).toBe(true);
    const open = [...fake.state.links.values()]
      .filter((l) => l.active)
      .reduce((s, l) => s + Math.max(0, (l.limit ?? 0) - l.count), 0);
    expect(open + sold(fake)).toBeLessThanOrEqual(CAPACITY);
  });

  it('is reopened when the owner moves the deadline later, and not when it moves back to the past', async () => {
    const fake = await started(10);
    await sync(fake, after);
    const later = workshopWith({
      earlyBird: {
        price: 5000,
        deadline: { at: '2027-01-10T23:59:59', zone: 'America/Los_Angeles' },
      },
    });
    await sync(fake, desiredFrom(later, SITE, AFTER));
    const earlyActive = () =>
      [...fake.state.links.values()].some(
        (l) => l.metadata.tier === 'early' && l.active,
      );
    expect(earlyActive()).toBe(true);
    expect(committedPlaces(fake)).toBe(CAPACITY);

    const past = workshopWith({
      earlyBird: {
        price: 5000,
        deadline: { at: '2026-12-31T23:59:59', zone: workshopInput.start.zone },
      },
    });
    await sync(fake, desiredFrom(past, SITE, AFTER));
    expect(earlyActive()).toBe(false);
    await sync(fake, desiredFrom(past, SITE, AFTER));
    expect(earlyActive()).toBe(false);
  });
});

describe('a sale that lands between the read and the first write of the cut-off run', () => {
  it('never puts more places on sale than the capacity after any write', async () => {
    const fake = await started(0);
    const seen = await observe(fake, after);
    const early = [...fake.state.links.values()].find(
      (l) => l.metadata.tier === 'early',
    );
    expect(early?.metadata.tier).toBe('early');
    fake.sell(early?.id ?? '', 20);
    let peak = 0;
    const write = fake.updateLink.bind(fake);
    fake.updateLink = async (...args: Parameters<FakeStripe['updateLink']>) => {
      await write(...args);
      peak = Math.max(peak, committedPlaces(fake));
    };
    await sync(fake, after, seen);
    expect(peak).toBeLessThanOrEqual(CAPACITY);
    expect(await pageText(fake)).toBe(`${String(CAPACITY - 20)} places left`);
  });
});
