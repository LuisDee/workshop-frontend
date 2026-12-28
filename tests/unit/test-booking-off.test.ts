import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { workshopSchema } from '../../src/lib/content-schema';
import { desiredFrom, roleOfLink } from '../../src/stripe/desired';
import { FakeStripe } from '../../src/stripe/fake';
import { SITE, stamped, sync } from './stripe-support';

const workshop = workshopSchema.parse(
  JSON.parse(
    readFileSync('src/content/workshops/beginner-heels-workshop.json', 'utf8'),
  ),
);
const ON_SALE = new Date('2026-12-28T12:00:00Z');

it('a sync of the real workshop closes the hidden test link and keeps both public links as they are', async () => {
  const fake = new FakeStripe();
  const withTestLink = {
    ...workshop,
    testBooking: { enabled: true, limit: 10 },
  };
  await sync(
    fake,
    await stamped(desiredFrom(withTestLink, SITE, ON_SALE), withTestLink),
  );
  const before = await fake.listLinks();
  expect(
    before.filter((l) => roleOfLink(l) === 'test' && l.active),
  ).toHaveLength(1);

  await sync(
    fake,
    await stamped(desiredFrom(workshop, SITE, ON_SALE), workshop),
  );

  const after = await fake.listLinks();
  expect(after.filter((l) => roleOfLink(l) === 'test' && l.active)).toEqual([]);
  const open = (links: typeof before) =>
    links
      .filter((l) => roleOfLink(l) !== 'test' && l.active)
      .map((l) => [l.id, l.url, l.limit]);
  expect(open(after)).toEqual(open(before));
  expect(open(after)).toHaveLength(2);
});
