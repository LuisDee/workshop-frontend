import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { workshopSchema, type Workshop } from '../../src/lib/content-schema';
import { apply, observe } from '../../src/stripe/apply';
import { desiredFrom, roleOfLink } from '../../src/stripe/desired';
import { generationOf } from '../../src/stripe/generation';
import type { FakeStripe } from '../../src/stripe/fake';
import type { Desired, Tier } from '../../src/stripe/model';
import { plan } from '../../src/stripe/plan';

const zone = 'America/Los_Angeles';

export const workshopInput = {
  slug: 'beginner-heels-workshop',
  title: 'Beginner Heels Workshop',
  hosts: ['Deja', 'Steph'],
  start: { at: '2027-01-23T12:00:00', zone },
  end: { at: '2027-01-23T16:00:00', zone },
  venue: { name: 'Example Studio', address: '1 Example Street' },
  price: 6500,
  currency: 'USD',
  earlyBird: { price: 5000, deadline: { at: '2026-12-31T23:59:59', zone } },
  intro: {
    heading: 'Heading',
    lead: 'A lead.',
    highlights: [{ title: 'A point', description: 'Described.' }],
    closing: 'A closing line.',
  },
  whatToExpect: [{ title: 'Warm up', description: 'Get ready to move.' }],
  tone: 'A community-building environment',
  capacity: 50,
  testBooking: { enabled: false, limit: 10 },
  stripeLookupKey: 'beginner-heels-2027-01-23',
  status: 'on-sale',
};

export const withTestBooking = {
  testBooking: { enabled: true, limit: 10 },
};

/** Tests prove no output holds it. */
export const FAKE_PROMO_CODE = 'FAKE-NOT-A-REAL-CODE';

export const SITE = 'https://workshop.example';

/** A site address the live job accepts; SITE is a placeholder it refuses. */
export const LIVE_SITE = 'https://workshop.dance';

export const DEADLINE_EPOCH = 1798790399;
export const BEFORE = new Date('2026-12-20T12:00:00Z');
export const LAST_EARLY_MOMENT = new Date(DEADLINE_EPOCH * 1000);
export const FIRST_LATE_MOMENT = new Date((DEADLINE_EPOCH + 1) * 1000);
export const AFTER = new Date('2027-01-05T12:00:00Z');

export function workshopWith(changes: Record<string, unknown>): Workshop {
  return workshopSchema.parse({ ...workshopInput, ...changes });
}

export const desired: Desired = desiredFrom(workshopWith({}), SITE, BEFORE);

export const desiredAfter: Desired = desiredFrom(workshopWith({}), SITE, AFTER);

export const repriced: Desired = desiredFrom(
  workshopWith({
    price: 7000,
    earlyBird: { price: 5500, deadline: workshopInput.earlyBird.deadline },
  }),
  SITE,
  BEFORE,
);

export const withoutEarlyBird: Desired = desiredFrom(
  workshopWith({ earlyBird: undefined }),
  SITE,
  BEFORE,
);

export async function stamped(
  want: Desired,
  workshop: Workshop = workshopWith({}),
  siteUrl: string = SITE,
): Promise<Desired> {
  return { ...want, generation: await generationOf(workshop, siteUrl) };
}

export async function planFor(fake: FakeStripe, want: Desired) {
  return plan(want, await observe(fake, want));
}

export async function sync(fake: FakeStripe, want: Desired = desired) {
  const actions = await planFor(fake, want);
  await apply(fake, actions);
  for (let more = 0; more < 10; more += 1) {
    const next = await planFor(fake, want);
    if (next.length === 0) break;
    await apply(fake, next);
  }
  return actions;
}

export async function writesDuring(
  fake: FakeStripe,
  job: () => Promise<unknown>,
) {
  const before = fake.writeCalls;
  await job();
  return fake.writeCalls - before;
}

export function stateOf(fake: FakeStripe) {
  return {
    products: [...fake.state.products.values()],
    prices: [...fake.state.prices.values()],
    links: [...fake.state.links.values()],
    promos: [...fake.state.promos.values()],
    coupons: [...fake.state.coupons.values()],
  };
}

export const activePrices = (fake: FakeStripe) =>
  [...fake.state.prices.values()].filter((p) => p.active);

export const activeLinks = (fake: FakeStripe) =>
  [...fake.state.links.values()].filter((l) => l.active);

export const activePromos = (fake: FakeStripe) =>
  [...fake.state.promos.values()].filter((p) => p.active);

export function siteFileWith(extra: Record<string, string>): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'site-'));
  const file = path.join(dir, 'site.json');
  writeFileSync(
    file,
    JSON.stringify({
      name: 'Workshop',
      url: LIVE_SITE,
      themeColor: '#111111',
      contact: {
        emailLabel: 'Contact us',
        hosts: [
          {
            name: 'A',
            label: 'A on Instagram',
            instagram: 'https://www.instagram.com/a',
          },
        ],
      },
      ...extra,
    }),
  );
  return file;
}

export const linksOf = (fake: FakeStripe, tier: Tier) =>
  [...fake.state.links.values()].filter((l) => roleOfLink(l) === tier);

export function activeLinkOf(fake: FakeStripe, tier: Tier) {
  const [found, ...rest] = linksOf(fake, tier).filter((l) => l.active);
  if (found === undefined || rest.length > 0) {
    throw new Error(
      `expected one active ${tier as string} link, found ${String(rest.length + (found === undefined ? 0 : 1))}`,
    );
  }
  return found;
}

export function priceByKey(fake: FakeStripe, lookupKey: string) {
  const found = [...fake.state.prices.values()].find(
    (p) => p.lookupKey === lookupKey,
  );
  if (found === undefined) throw new Error(`no price holds ${lookupKey}`);
  return found;
}

export function committedPlaces(fake: FakeStripe): number {
  let total = 0;
  for (const link of fake.state.links.values()) {
    if (roleOfLink(link) === 'test') continue;
    total += link.count;
    if (link.active) {
      total += Math.max(0, (link.limit ?? 1_000_000) - link.count);
    }
  }
  return total;
}

export const testBookingModes = [
  { name: 'test booking off', enabled: false },
  { name: 'test booking on', enabled: true },
] as const;

export function testBookingWorkshop(
  enabled: boolean,
  changes: Record<string, unknown> = {},
): Workshop {
  return workshopWith({ testBooking: { enabled, limit: 10 }, ...changes });
}

/**
 * `--live --apply` is refused without a plan digest. This runs the dry run
 * with the same flags and returns the apply flags with its digest added.
 */
export async function withLiveDigest(
  argv: readonly string[],
  dryRun: (argv: string[]) => Promise<readonly string[]>,
): Promise<string[]> {
  if (!argv.includes('--apply') || argv.includes('--expect-digest')) {
    return [...argv];
  }
  const lines = await dryRun(argv.filter((a) => a !== '--apply'));
  const found = lines.filter((l) => l.startsWith('plan digest: '));
  if (found.length !== 1) throw new Error('the dry run printed no plan digest');
  return [...argv, '--expect-digest', (found[0] ?? '').slice(13)];
}
