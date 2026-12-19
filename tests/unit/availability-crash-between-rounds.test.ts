// The cut-off sync runs in two rounds: close the early link, read again, then
// raise the standard link. A run that dies between the rounds (job timeout,
// a Stripe 5xx on the second read) leaves the page's availability wrong until
// the next good run.
import { expect, it } from 'vitest';
import { readPlaces } from '../../src/availability/read';
import {
  availabilityLine,
  availabilityText,
} from '../../src/lib/availability-line';
import { sync } from '../../src/stripe/apply';
import { desiredFrom } from '../../src/stripe/desired';
import { FakeStripe } from '../../src/stripe/fake';
import { AFTER, BEFORE, SITE, workshopWith } from './stripe-support';

async function shownAfterCrash(sold: number) {
  const w = workshopWith({ capacity: 50 });
  const fake = new FakeStripe();
  await sync(fake, desiredFrom(w, SITE, BEFORE));
  const early = [...fake.state.links.values()].find(
    (l) => l.metadata.tier === 'early',
  );
  if (early === undefined) throw new Error('no early link');
  if (sold > 0) fake.sell(early.id, sold);
  await sync(fake, desiredFrom(w, SITE, BEFORE)); // settle the shares
  const pageText = async () => {
    const now = new Date();
    const places = await readPlaces(
      fake,
      { lookupKey: w.stripeLookupKey },
      { timeoutMs: 1000, now: () => now, log: () => undefined },
    );
    return availabilityText(
      availabilityLine({ places, fetchedAt: now.getTime() }, now.getTime()),
    );
  };
  fake.crashAfter(1);
  await sync(fake, desiredFrom(w, SITE, AFTER)).catch(() => undefined);
  const text = await pageText();
  fake.crashAfter(Infinity);
  await sync(fake, desiredFrom(w, SITE, AFTER));
  const settledText = await pageText();
  const total = [...fake.state.links.values()].reduce((s, l) => s + l.count, 0);
  return { text, settledText, reallyLeft: 50 - total };
}

it('after a run dies between the rounds, the page shows the places that are left', async () => {
  const a = await shownAfterCrash(10);
  const b = await shownAfterCrash(49);
  console.log(
    `40 left: page shows "${a.text}", really ${String(a.reallyLeft)} left`,
  );
  console.log(
    `1 left: page shows "${b.text}", really ${String(b.reallyLeft)} left`,
  );
  // Between the rounds the page may say "Limited places"; it never says a wrong count.
  expect([`${String(a.reallyLeft)} places left`, 'Limited places']).toContain(
    a.text,
  );
  expect(['1 place left', 'Limited places']).toContain(b.text);
  expect(a.settledText).toBe(`${String(a.reallyLeft)} places left`);
  expect(b.settledText).toBe('1 place left');
});
