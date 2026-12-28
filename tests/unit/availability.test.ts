import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLinkReader } from '../../src/availability';
import { offlineReader } from '../../src/availability/offline';
import { readPlaces } from '../../src/availability/read';
import type { LinkReader } from '../../src/availability/types';
import { workshopSchema } from '../../src/lib/content-schema';
import { apply } from '../../src/stripe/apply';
import {
  roleOfLink,
  TIER_METADATA_KEY,
  WORKSHOP_METADATA_KEY,
} from '../../src/stripe/desired';
import { FakeStripe } from '../../src/stripe/fake';
import { StripePermissionDenied } from '../../src/stripe/gateway';
import { createRealGateway, type StripeClient } from '../../src/stripe/real';
import type { ObservedLink } from '../../src/stripe/model';
import { fakeKey } from './fake-keys';
import { desired, planFor, workshopWith } from './stripe-support';

const KEY = desired.workshop;
const CAPACITY = desired.capacity;
const WORKSHOP = { lookupKey: KEY };
const TIMEOUT_MS = 3000;
const READ_AT = new Date('2027-01-02T03:04:05.000Z');
const READ_AT_ISO = '2027-01-02T03:04:05.000Z';

function harness() {
  const lines: Record<string, unknown>[] = [];
  return {
    lines,
    options: {
      timeoutMs: TIMEOUT_MS,
      now: () => READ_AT,
      log: (line: Record<string, unknown>) => lines.push(line),
    },
  };
}

async function syncedFake() {
  const fake = new FakeStripe();
  await apply(fake, await planFor(fake, desired));
  return fake;
}

const link = (changes: Record<string, unknown>): ObservedLink =>
  ({
    id: 'plink_x',
    active: true,
    metadata: { [WORKSHOP_METADATA_KEY]: KEY },
    limit: 50,
    count: 3,
    ...changes,
  }) as unknown as ObservedLink;

const readerOf = (...links: ObservedLink[]): LinkReader => ({
  listLinks: () => Promise.resolve(links),
});

const failing = (error: Error): LinkReader => ({
  listLinks: () => Promise.reject(error),
});

const known = (count: number, left: number) => ({
  kind: 'known',
  limit: count + left,
  count,
  left,
  soldOut: left === 0,
  readAt: READ_AT_ISO,
});

const tiered = (tier: string, changes: Record<string, unknown> = {}) =>
  link({
    id: `plink_${tier}`,
    metadata: { [WORKSHOP_METADATA_KEY]: KEY, [TIER_METADATA_KEY]: tier },
    ...changes,
  });

describe('an early link that has been retired but not settled', () => {
  const retired = (changes: Record<string, unknown>) =>
    tiered('early', {
      active: false,
      limit: 5,
      count: 5,
      metadata: {
        [WORKSHOP_METADATA_KEY]: KEY,
        [TIER_METADATA_KEY]: 'early',
        early_ended: 'D1',
        ...changes,
      },
    });
  const standardOpen = tiered('standard', { limit: 3, count: 0 });
  const read = (...links: ObservedLink[]) =>
    readPlaces(readerOf(...links), WORKSHOP, harness().options);

  it('reads as unknown even with no open places left on it', async () => {
    expect(await read(retired({}), standardOpen)).toEqual({ kind: 'unknown' });
    const { lines, options } = harness();
    await readPlaces(readerOf(retired({}), standardOpen), WORKSHOP, options);
    expect(lines).toContainEqual(
      expect.objectContaining({ outcome: 'unknown', reason: 'settling' }),
    );
  });

  it('reads as unknown when the settle marker is for another deadline', async () => {
    expect(await read(retired({ early_settled: 'D0' }), standardOpen)).toEqual({
      kind: 'unknown',
    });
  });

  it('reads as before once settled', async () => {
    expect(await read(retired({ early_settled: 'D1' }), standardOpen)).toEqual(
      known(5, 3),
    );
  });

  it('ignores an old settlement stamp on a manually closed link with no retirement date', async () => {
    const closed = tiered('early', {
      active: false,
      count: 2,
      metadata: {
        [WORKSHOP_METADATA_KEY]: KEY,
        [TIER_METADATA_KEY]: 'early',
        early_settled: 'D0',
      },
    });
    expect(await read(closed, standardOpen)).toEqual(known(2, 3));
  });

  it('does not read a settled link as in transit after the deadline moved and a price change replaced it', async () => {
    const replaced = retired({ early_settled: 'D1', early_ended: 'D1' });
    const newer = tiered('early', { limit: 4, count: 1 });
    expect(await read(replaced, newer, standardOpen)).toEqual(known(6, 6));
  });
});

describe('the places left from the two Payment Links', () => {
  it('is what the active links have left, from the links the sync made', async () => {
    const fake = await syncedFake();
    const [early, standard] = ['early', 'standard'].map((tier) =>
      [...fake.state.links.values()].find(
        (l) => (l.metadata.tier ?? 'standard') === tier,
      ),
    );
    fake.sell(early?.id ?? '', 4);
    fake.sell(standard?.id ?? '', 1);
    const { lines, options } = harness();
    expect(await readPlaces(fake, WORKSHOP, options)).toEqual(
      known(5, CAPACITY - 5),
    );
    expect(lines).toEqual([{ event: 'availability', outcome: 'known' }]);
  });

  it('follows a capacity raised in Stripe before the build knows it', async () => {
    const { options } = harness();
    expect(
      await readPlaces(
        readerOf(
          tiered('early', { limit: 59, count: 49 }),
          tiered('standard', { limit: 1, count: 1 }),
        ),
        WORKSHOP,
        options,
      ),
    ).toEqual(known(50, 10));
  });

  it('counts the place on the standard link when the early link is full', async () => {
    const { options } = harness();
    expect(
      await readPlaces(
        readerOf(
          tiered('early', { limit: 49, count: 49 }),
          tiered('standard', { limit: 1, count: 0 }),
        ),
        WORKSHOP,
        options,
      ),
    ).toEqual(known(49, 1));
  });

  it('adds the sales of an inactive link, gives it no places, and ignores links of other workshops', async () => {
    const { options } = harness();
    const places = await readPlaces(
      readerOf(
        tiered('early', { active: false, limit: 20, count: 7 }),
        tiered('standard', { limit: 5, count: 2 }),
        link({
          id: 'other',
          metadata: { [WORKSHOP_METADATA_KEY]: 'other' },
          count: 9,
        }),
      ),
      WORKSHOP,
      options,
    );
    expect(places).toEqual(known(9, 3));
  });

  it('reads a workshop made before tiers, one link with no tier, as the standard link', async () => {
    const { options } = harness();
    expect(
      await readPlaces(readerOf(link({ count: 3 })), WORKSHOP, options),
    ).toEqual(known(3, 47));
  });

  it('is sold out only when no active link has a place, whichever link made the sales', async () => {
    const { options } = harness();
    expect(
      await readPlaces(
        readerOf(
          tiered('early', { active: false, limit: 49, count: 49 }),
          tiered('standard', { limit: 1, count: 0 }),
        ),
        WORKSHOP,
        options,
      ),
    ).toEqual(known(49, 1));
    expect(
      await readPlaces(
        readerOf(
          tiered('early', { active: false, limit: 49, count: 49 }),
          tiered('standard', { active: false, limit: 1, count: 1 }),
        ),
        WORKSHOP,
        options,
      ),
    ).toEqual(known(50, 0));
  });

  it('says sold out when both links are at their limit', async () => {
    const { options } = harness();
    expect(
      await readPlaces(
        readerOf(
          tiered('early', { limit: 40, count: 40 }),
          tiered('standard', { limit: 10, count: 10 }),
        ),
        WORKSHOP,
        options,
      ),
    ).toEqual(known(50, 0));
  });

  it('says no places are left, not a negative number, when a link counts past its limit', async () => {
    const { options } = harness();
    expect(
      await readPlaces(
        readerOf(
          tiered('early', { limit: 40, count: 41 }),
          tiered('standard', { limit: 12, count: 11 }),
        ),
        WORKSHOP,
        options,
      ),
    ).toEqual(known(52, 1));
  });
});

describe('a link of ours that nobody can buy from', () => {
  it.each([
    ['one link closed by hand with places left', [link({ active: false })]],
    [
      'several links closed by hand',
      [link({ id: 'a', active: false }), link({ id: 'b', active: false })],
    ],
    [
      'a closed link of ours beside a link of another workshop',
      [
        link({ active: false }),
        link({ id: 'o', metadata: { [WORKSHOP_METADATA_KEY]: 'other' } }),
      ],
    ],
  ])('reads as closed for %s', async (_name, links) => {
    const { lines, options } = harness();
    expect(await readPlaces(readerOf(...links), WORKSHOP, options)).toEqual({
      kind: 'closed',
      readAt: READ_AT_ISO,
    });
    expect(lines).toEqual([{ event: 'availability', outcome: 'known' }]);
  });

  it('still reads the count of a link that Stripe closed at its limit', async () => {
    const { options } = harness();
    expect(
      await readPlaces(
        readerOf(link({ active: false, count: 50 })),
        WORKSHOP,
        options,
      ),
    ).toMatchObject({ kind: 'known', soldOut: true });
  });

  it('prefers the open link over a closed one', async () => {
    const { options } = harness();
    expect(
      await readPlaces(
        readerOf(link({ id: 'old', active: false }), link({ id: 'new' })),
        WORKSHOP,
        options,
      ),
    ).toMatchObject({ kind: 'known', soldOut: false });
  });
});

describe.each([
  ['no link', [], 'link-missing'],
  [
    'only links of other workshops',
    [link({ metadata: { [WORKSHOP_METADATA_KEY]: 'other' } })],
    'link-missing',
  ],
  [
    'one link whose count is missing, beside a good one',
    [tiered('early', { count: undefined }), tiered('standard')],
    'malformed',
  ],
  [
    'a link with no limit, beside a good one',
    [tiered('early', { limit: null }), tiered('standard')],
    'malformed',
  ],
  [
    'an inactive link with no limit',
    [tiered('early', { active: false, limit: null }), tiered('standard')],
    'malformed',
  ],
  ['a string limit', [tiered('standard', { limit: '50' })], 'malformed'],
  ['a float limit', [tiered('standard', { limit: 1.5 })], 'malformed'],
  ['a negative limit', [tiered('standard', { limit: -1 })], 'malformed'],
  ['a negative count', [tiered('standard', { count: -1 })], 'malformed'],
  ['a string count', [tiered('standard', { count: '3' })], 'malformed'],
  ['a float count', [tiered('standard', { count: 1.5 })], 'malformed'],
  ['an unsafe count', [tiered('standard', { count: 2 ** 53 })], 'malformed'],
  [
    'a combined capacity too large to count safely',
    [
      tiered('early', {
        count: Number.MAX_SAFE_INTEGER,
        limit: Number.MAX_SAFE_INTEGER,
      }),
      tiered('standard', { count: 0, limit: 1 }),
    ],
    'malformed',
  ],
  ['a NaN count', [tiered('standard', { count: Number.NaN })], 'malformed'],
  [
    'a bad count on an inactive link',
    [tiered('early', { active: false, count: null }), tiered('standard')],
    'malformed',
  ],
] as const)('%s', (_name, links, reason) => {
  it('says unknown and logs why', async () => {
    const { lines, options } = harness();
    expect(await readPlaces(readerOf(...links), WORKSHOP, options)).toEqual({
      kind: 'unknown',
    });
    expect(lines).toEqual([
      { event: 'availability', outcome: 'unknown', reason },
    ]);
  });
});

describe('when Stripe cannot be asked', () => {
  it('says unknown and keeps the key out of the answer and the log', async () => {
    const key = fakeKey('rk_test_', 'SECRETBODY1234567890');
    const { lines, options } = harness();
    const places = await readPlaces(
      failing(new Error(`bad key ${key} at https://api.stripe.com/v1`)),
      WORKSHOP,
      options,
    );
    expect(places).toEqual({ kind: 'unknown' });
    expect(lines).toEqual([
      { event: 'availability', outcome: 'unknown', reason: 'stripe' },
    ]);
    const seen = JSON.stringify([places, lines]);
    expect(seen).not.toContain('SECRETBODY');
    expect(seen).not.toContain('rk_test_');
    expect(seen).not.toContain('stripe.com');
  });

  it('says unknown for a rejection that is not an Error', async () => {
    const { lines, options } = harness();
    expect(
      await readPlaces(failing('boom' as unknown as Error), WORKSHOP, options),
    ).toEqual({
      kind: 'unknown',
    });
    expect(lines).toEqual([
      { event: 'availability', outcome: 'unknown', reason: 'stripe' },
    ]);
  });

  it('says unknown for a reader that throws at once', async () => {
    const { lines, options } = harness();
    const reader: LinkReader = {
      listLinks: () => {
        throw new Error('sync boom');
      },
    };
    expect(await readPlaces(reader, WORKSHOP, options)).toEqual({
      kind: 'unknown',
    });
    expect(lines).toEqual([
      { event: 'availability', outcome: 'unknown', reason: 'stripe' },
    ]);
  });

  it('names a refused key as a permission problem', async () => {
    const { lines, options } = harness();
    await readPlaces(
      failing(new StripePermissionDenied('listLinks', 'needs more')),
      WORKSHOP,
      options,
    );
    expect(lines).toEqual([
      { event: 'availability', outcome: 'unknown', reason: 'permission' },
    ]);
  });
});

describe('a Stripe that never answers', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const hanging: LinkReader = { listLinks: () => new Promise(() => undefined) };

  it('says unknown once the time is up, and not before', async () => {
    const { lines, options } = harness();
    const pending = readPlaces(hanging, WORKSHOP, options);
    await vi.advanceTimersByTimeAsync(TIMEOUT_MS - 1);
    expect(lines).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(await pending).toEqual({ kind: 'unknown' });
    expect(lines).toEqual([
      { event: 'availability', outcome: 'unknown', reason: 'timeout' },
    ]);
  });

  it('leaves no timer behind after an answer or a failure', async () => {
    const { options } = harness();
    await readPlaces(readerOf(link({})), WORKSHOP, options);
    expect(vi.getTimerCount()).toBe(0);
    await readPlaces(failing(new Error('x')), WORKSHOP, options);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not wait for the timer when Stripe answers', async () => {
    const { options } = harness();
    const pending = readPlaces(readerOf(link({})), WORKSHOP, options);
    expect(await pending).toMatchObject({ kind: 'known' });
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('offline', () => {
  const file = workshopSchema.parse(
    JSON.parse(
      readFileSync(
        'src/content/workshops/beginner-heels-workshop.json',
        'utf8',
      ),
    ),
  );

  it('answers from the workshop file: its capacity, nobody booked', async () => {
    const reader = await offlineReader(file);
    const { options } = harness();
    expect(
      await readPlaces(reader, { lookupKey: file.stripeLookupKey }, options),
    ).toEqual({
      kind: 'known',
      limit: file.capacity,
      count: 0,
      left: file.capacity,
      soldOut: false,
      readAt: READ_AT_ISO,
    });
  });

  it('follows the capacity of whatever workshop it is given', async () => {
    const other = workshopWith({ capacity: 12 });
    const { options } = harness();
    expect(
      await readPlaces(
        await offlineReader(other),
        { lookupKey: other.stripeLookupKey },
        options,
      ),
    ).toEqual({
      kind: 'known',
      limit: 12,
      count: 0,
      left: 12,
      soldOut: false,
      readAt: READ_AT_ISO,
    });
  });

  it('is chosen by the offline flag, even without a key', async () => {
    const reader = await createLinkReader({
      offline: true,
      key: undefined,
      env: {},
      workshop: file,
    });
    const links = (await reader?.listLinks()) ?? [];
    const sold = links.filter((l) => roleOfLink(l) !== 'test');
    const limits = sold.map((l) => l.limit ?? 0);
    expect(limits.length).toBeGreaterThan(0);
    expect(limits.reduce((sum, limit) => sum + limit, 0)).toBe(file.capacity);
    expect(
      links.filter((l) => roleOfLink(l) === 'test').map((l) => l.limit),
    ).toEqual([file.testBooking.limit]);
  });
});

describe('the real reader', () => {
  it('is not built without a key', async () => {
    expect(
      await createLinkReader({
        offline: false,
        key: undefined,
        env: {},
        workshop: workshopWith({}),
      }),
    ).toBeUndefined();
  });

  it('has no reader for a blank key, which the Stripe client would reject', async () => {
    expect(
      await createLinkReader({
        offline: false,
        key: '',
        env: {},
        workshop: workshopWith({}),
      }),
    ).toBeUndefined();
  });

  it('is built with a key, without calling Stripe', async () => {
    const key = fakeKey('rk_test_', 'ABCDEFGHIJKLMNOP');
    const reader = await createLinkReader({
      offline: false,
      key,
      env: {
        APP_ENV: 'preview',
        STRIPE_SECRET_KEY: key,
        STRIPE_ACCOUNT_ID: 'acct_1Uot77PUNjop5cR2',
      },
      workshop: workshopWith({}),
    });
    expect(typeof reader?.listLinks).toBe('function');
  });
});

describe('a Payment Link as Stripe returns it', () => {
  const rawLink = (completedSessions: Record<string, unknown>) => ({
    id: 'plink_1',
    active: true,
    url: 'https://buy.stripe.com/test',
    metadata: { [WORKSHOP_METADATA_KEY]: KEY },
    after_completion: { type: 'hosted_confirmation' },
    automatic_tax: { enabled: false },
    custom_fields: [],
    restrictions: { completed_sessions: completedSessions },
  });

  const gatewayReturning = (link: unknown) =>
    createRealGateway(fakeKey('rk_test_', 'ReturnedLink123456'), {
      paymentLinks: {
        list: () => ({ autoPagingToArray: () => Promise.resolve([link]) }),
      },
    } as unknown as StripeClient);

  it('gives known places when limit and count are both there', async () => {
    const { lines, options } = harness();
    const places = await readPlaces(
      gatewayReturning(rawLink({ limit: 50, count: 7 })),
      WORKSHOP,
      options,
    );
    expect(places).toEqual({
      kind: 'known',
      limit: 50,
      count: 7,
      left: 43,
      soldOut: false,
      readAt: READ_AT_ISO,
    });
    expect(lines).toEqual([{ event: 'availability', outcome: 'known' }]);
  });

  it('gives unknown, not all places free, when the count is missing', async () => {
    const { lines, options } = harness();
    const places = await readPlaces(
      gatewayReturning(rawLink({ limit: 50 })),
      WORKSHOP,
      options,
    );
    expect(places).toEqual({ kind: 'unknown' });
    expect(lines).toEqual([
      { event: 'availability', outcome: 'unknown', reason: 'malformed' },
    ]);
  });
});

describe('a settled early link with open places and a sold out standard link', () => {
  it('reads as sold out, not as closed by hand', async () => {
    const settled = tiered('early', {
      active: false,
      limit: 9,
      count: 5,
      metadata: {
        [WORKSHOP_METADATA_KEY]: KEY,
        [TIER_METADATA_KEY]: 'early',
        early_ended: 'D1',
        early_settled: 'D1',
      },
    });
    const standardFull = tiered('standard', { limit: 3, count: 3 });
    expect(
      await readPlaces(
        readerOf(settled, standardFull),
        WORKSHOP,
        harness().options,
      ),
    ).toEqual(known(8, 0));
  });
});

describe('a booking on the unlisted test link', () => {
  const COUPON = 'test-coupon';
  const WITH_COUPON = { lookupKey: KEY, testCouponId: COUPON };
  const publicLink = link({
    id: 'plink_public',
    limit: CAPACITY,
    count: CAPACITY - 1,
  });
  const testLink = (count: number) =>
    link({
      id: 'plink_test',
      limit: 10,
      count,
      metadata: { [WORKSHOP_METADATA_KEY]: KEY, test_booking: 'true' },
    });
  const readerWith = (redeemed: number | undefined, ...links: ObservedLink[]) =>
    ({
      listLinks: () => Promise.resolve(links),
      getCoupon: () =>
        Promise.resolve(
          redeemed === undefined ? undefined : { timesRedeemed: redeemed },
        ),
    }) as unknown as LinkReader;
  const read = (reader: LinkReader) =>
    readPlaces(reader, WITH_COUPON, harness().options);

  it('holds a place when the buyer paid full price', async () => {
    expect(await read(readerWith(0, publicLink, testLink(1)))).toEqual(
      known(CAPACITY, 0),
    );
  });

  it('holds no place when the 100% coupon made it free', async () => {
    expect(await read(readerWith(3, publicLink, testLink(3)))).toEqual(
      known(CAPACITY - 1, 1),
    );
  });

  it('holds one place for each paid session among free ones', async () => {
    expect(await read(readerWith(2, publicLink, testLink(3)))).toEqual(
      known(CAPACITY, 0),
    );
  });

  it('leaves the last place open when only another workshop has a paid test booking', async () => {
    const other = {
      ...testLink(1),
      id: 'plink_other',
      metadata: { [WORKSHOP_METADATA_KEY]: 'other', test_booking: 'true' },
    };
    expect(await read(readerWith(1, publicLink, testLink(1), other))).toEqual(
      known(CAPACITY - 1, 1),
    );
  });

  it.each([
    ['no coupon id', WORKSHOP, readerWith(1, publicLink, testLink(1))],
    ['no coupon reader', WITH_COUPON, readerOf(publicLink, testLink(1))],
    [
      'a negative redemption count',
      WITH_COUPON,
      readerWith(-1, publicLink, testLink(1)),
    ],
    [
      'a fractional redemption count',
      WITH_COUPON,
      readerWith(0.5, publicLink, testLink(1)),
    ],
  ] as const)(
    'reports malformed data for a test booking with %s',
    async (_name, workshop, reader) => {
      const { lines, options } = harness();
      expect(await readPlaces(reader, workshop, options)).toEqual({
        kind: 'unknown',
      });
      expect(lines).toEqual([
        { event: 'availability', outcome: 'unknown', reason: 'malformed' },
      ]);
    },
  );

  it('reads as unknown when the coupon cannot be read', async () => {
    const { lines, options } = harness();
    const reader = readerWith(undefined, publicLink, testLink(1));
    expect(await readPlaces(reader, WITH_COUPON, options)).toEqual({
      kind: 'unknown',
    });
    expect(lines).toContainEqual(
      expect.objectContaining({ reason: 'malformed' }),
    );
  });

  it('needs no coupon read while the test link has no sessions', async () => {
    expect(await read(readerOf(publicLink, testLink(0)))).toEqual(
      known(CAPACITY - 1, 1),
    );
  });
});
