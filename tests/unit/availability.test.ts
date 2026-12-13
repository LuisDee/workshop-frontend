import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLinkReader } from '../../src/availability';
import { offlineReader } from '../../src/availability/offline';
import { readPlaces } from '../../src/availability/read';
import type { LinkReader } from '../../src/availability/types';
import { workshopSchema } from '../../src/lib/content-schema';
import { apply } from '../../src/stripe/apply';
import { WORKSHOP_METADATA_KEY } from '../../src/stripe/desired';
import { FakeStripe } from '../../src/stripe/fake';
import { StripePermissionDenied } from '../../src/stripe/gateway';
import { createRealGateway, type StripeClient } from '../../src/stripe/real';
import type { ObservedLink } from '../../src/stripe/model';
import { fakeKey } from './fake-keys';
import { desired, planFor, workshopWith } from './stripe-support';

const KEY = desired.price.lookupKey;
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

describe('a place count from a Payment Link', () => {
  it('is known from the link the sync made, after a sale', async () => {
    const fake = await syncedFake();
    const [made] = [...fake.state.links.values()];
    fake.sell(made?.id ?? '', 4);
    const { lines, options } = harness();
    expect(await readPlaces(fake, KEY, options)).toEqual({
      kind: 'known',
      limit: 50,
      count: 4,
      left: 46,
      soldOut: false,
      readAt: READ_AT_ISO,
    });
    expect(lines).toEqual([{ event: 'availability', outcome: 'known' }]);
  });

  it('ignores links of other workshops and inactive links', async () => {
    const { options } = harness();
    const places = await readPlaces(
      readerOf(
        link({
          id: 'a',
          metadata: { [WORKSHOP_METADATA_KEY]: 'other' },
          count: 9,
        }),
        link({ id: 'b', active: false, count: 8 }),
        link({ id: 'c', count: 2 }),
      ),
      KEY,
      options,
    );
    expect(places).toEqual({
      kind: 'known',
      limit: 50,
      count: 2,
      left: 48,
      soldOut: false,
      readAt: READ_AT_ISO,
    });
  });

  it('accepts an empty and a full link', async () => {
    const { options } = harness();
    expect(
      await readPlaces(readerOf(link({ count: 0 })), KEY, options),
    ).toEqual({
      kind: 'known',
      limit: 50,
      count: 0,
      left: 50,
      soldOut: false,
      readAt: READ_AT_ISO,
    });
    expect(
      await readPlaces(readerOf(link({ count: 50 })), KEY, options),
    ).toEqual({
      kind: 'known',
      limit: 50,
      count: 50,
      left: 0,
      soldOut: true,
      readAt: READ_AT_ISO,
    });
    expect(
      await readPlaces(readerOf(link({ limit: 1, count: 0 })), KEY, options),
    ).toEqual({
      kind: 'known',
      limit: 1,
      count: 0,
      left: 1,
      soldOut: false,
      readAt: READ_AT_ISO,
    });
  });
});

describe('closed links', () => {
  it('reads a full closed link as sold out', async () => {
    const { options } = harness();
    expect(
      await readPlaces(
        readerOf(link({ active: false, count: 50 })),
        KEY,
        options,
      ),
    ).toEqual({
      kind: 'known',
      limit: 50,
      count: 50,
      left: 0,
      soldOut: true,
      readAt: READ_AT_ISO,
    });
  });

  it('prefers the one open link over a full closed one', async () => {
    const { options } = harness();
    expect(
      await readPlaces(
        readerOf(
          link({ id: 'old', active: false, count: 50 }),
          link({ id: 'new', limit: 20, count: 5 }),
        ),
        KEY,
        options,
      ),
    ).toMatchObject({ limit: 20, count: 5, left: 15, soldOut: false });
  });

  it('ignores a full closed link of another workshop', async () => {
    const { options } = harness();
    expect(
      await readPlaces(
        readerOf(
          link({
            active: false,
            count: 50,
            metadata: { [WORKSHOP_METADATA_KEY]: 'other' },
          }),
        ),
        KEY,
        options,
      ),
    ).toEqual({ kind: 'unknown' });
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
    expect(await readPlaces(readerOf(...links), KEY, options)).toEqual({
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
        KEY,
        options,
      ),
    ).toMatchObject({ kind: 'known', soldOut: true });
  });

  it('prefers the open link over a closed one', async () => {
    const { options } = harness();
    expect(
      await readPlaces(
        readerOf(link({ id: 'old', active: false }), link({ id: 'new' })),
        KEY,
        options,
      ),
    ).toMatchObject({ kind: 'known', soldOut: false });
  });
});

describe.each([
  ['no link', [], 'link-missing'],
  [
    'two full closed links',
    [
      link({ id: 'a', active: false, count: 50 }),
      link({ id: 'b', active: false, count: 50 }),
    ],
    'link-ambiguous',
  ],
  [
    'two open links beside a closed one',
    [
      link({ id: 'a' }),
      link({ id: 'b' }),
      link({ id: 'c', active: false, count: 50 }),
    ],
    'link-ambiguous',
  ],
  [
    'only other workshops',
    [link({ metadata: { [WORKSHOP_METADATA_KEY]: 'other' } })],
    'link-missing',
  ],
  ['two links', [link({ id: 'a' }), link({ id: 'b' })], 'link-ambiguous'],
  ['no cap', [link({ limit: null })], 'malformed'],
  ['a zero cap', [link({ limit: 0 })], 'malformed'],
  ['a string limit', [link({ limit: '50' })], 'malformed'],
  ['a float limit', [link({ limit: 50.5 })], 'malformed'],
  ['an unsafe limit', [link({ limit: 2 ** 53 })], 'malformed'],
  ['a NaN limit', [link({ limit: Number.NaN })], 'malformed'],
  ['a negative count', [link({ count: -1 })], 'malformed'],
  ['a string count', [link({ count: '3' })], 'malformed'],
  ['a float count', [link({ count: 1.5 })], 'malformed'],
  ['an unsafe count', [link({ count: 2 ** 53 })], 'malformed'],
  ['a NaN count', [link({ count: Number.NaN })], 'malformed'],
  ['a missing count', [link({ count: undefined })], 'malformed'],
] as const)('%s', (_name, links, reason) => {
  it('says unknown and logs why', async () => {
    const { lines, options } = harness();
    expect(await readPlaces(readerOf(...links), KEY, options)).toEqual({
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
      KEY,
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
      await readPlaces(failing('boom' as unknown as Error), KEY, options),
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
    expect(await readPlaces(reader, KEY, options)).toEqual({ kind: 'unknown' });
    expect(lines).toEqual([
      { event: 'availability', outcome: 'unknown', reason: 'stripe' },
    ]);
  });

  it('names a refused key as a permission problem', async () => {
    const { lines, options } = harness();
    await readPlaces(
      failing(new StripePermissionDenied('listLinks', 'needs more')),
      KEY,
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
    const pending = readPlaces(hanging, KEY, options);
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
    await readPlaces(readerOf(link({})), KEY, options);
    expect(vi.getTimerCount()).toBe(0);
    await readPlaces(failing(new Error('x')), KEY, options);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not wait for the timer when Stripe answers', async () => {
    const { options } = harness();
    const pending = readPlaces(readerOf(link({})), KEY, options);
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
    expect(await readPlaces(reader, file.stripeLookupKey, options)).toEqual({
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
        other.stripeLookupKey,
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
      workshop: file,
    });
    const links = await reader?.listLinks();
    expect(links).toHaveLength(1);
    expect(links?.[0]?.limit).toBe(file.capacity);
  });
});

describe('the real reader', () => {
  it('is not built without a key', async () => {
    expect(
      await createLinkReader({
        offline: false,
        key: undefined,
        workshop: workshopWith({}),
      }),
    ).toBeUndefined();
  });

  it('has no reader for a blank key, which the Stripe client would reject', async () => {
    expect(
      await createLinkReader({
        offline: false,
        key: '',
        workshop: workshopWith({}),
      }),
    ).toBeUndefined();
  });

  it('is built with a key, without calling Stripe', async () => {
    const reader = await createLinkReader({
      offline: false,
      key: fakeKey('rk_test_', 'ABCDEFGHIJKLMNOP'),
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
      KEY,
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
      KEY,
      options,
    );
    expect(places).toEqual({ kind: 'unknown' });
    expect(lines).toEqual([
      { event: 'availability', outcome: 'unknown', reason: 'malformed' },
    ]);
  });
});
