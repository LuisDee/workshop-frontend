import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createAvailabilityHandler,
  type HandlerDeps,
} from '../../src/availability/handler';
import type { LinkReader } from '../../src/availability/types';
import { WORKSHOP_METADATA_KEY } from '../../src/stripe/desired';
import type { ObservedLink } from '../../src/stripe/model';
import { fakeKey } from './fake-keys';
import { workshopWith } from './stripe-support';

const workshop = workshopWith({});
const NOW = new Date('2027-01-02T03:04:05.000Z');

const link = (changes: Record<string, unknown>): ObservedLink =>
  ({
    id: 'plink_x',
    active: true,
    metadata: { [WORKSHOP_METADATA_KEY]: workshop.stripeLookupKey },
    limit: 50,
    count: 3,
    ...changes,
  }) as unknown as ObservedLink;

const readerOf = (...links: ObservedLink[]): LinkReader => ({
  listLinks: () => Promise.resolve(links),
});

const UNKNOWN = { kind: 'unknown' };

function setup(overrides: Partial<HandlerDeps> = {}) {
  const lines: Record<string, unknown>[] = [];
  const cache: (false | { maxAge: number })[] = [];
  const makeReader = vi.fn(() => Promise.resolve(readerOf(link({}))));
  const handle = createAvailabilityHandler({
    findWorkshop: (slug) =>
      Promise.resolve(slug === workshop.slug ? workshop : undefined),
    offline: false,
    key: fakeKey('rk_test_', 'HandlerKey1234567890'),
    log: (line) => lines.push(line),
    now: () => NOW,
    makeReader,
    ...overrides,
  });
  const askWith = (params: { slug?: string }) =>
    handle({ params, cache: { set: (options) => cache.push(options) } });
  const ask = (slug: string = workshop.slug) => askWith({ slug });
  return { ask, askWith, lines, cache, makeReader };
}

const reason = (lines: Record<string, unknown>[]) =>
  lines.map((line) => line.reason);

describe('a known answer', () => {
  it('gives the places left, the read time, and is cached for 30 seconds', async () => {
    const { ask, cache, lines } = setup();
    const response = await ask();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      kind: 'known',
      limit: 50,
      count: 3,
      left: 47,
      soldOut: false,
      tier: 'standard',
      readAt: '2027-01-02T03:04:05.000Z',
    });
    expect(cache).toEqual([{ maxAge: 30 }]);
    expect(lines).toEqual([{ event: 'availability', outcome: 'known' }]);
  });

  it('says sold out, zero left, for a closed link that is full', async () => {
    const { ask } = setup({
      makeReader: () =>
        Promise.resolve(readerOf(link({ active: false, count: 50 }))),
    });
    expect(await (await ask()).json()).toMatchObject({
      kind: 'known',
      left: 0,
      soldOut: true,
    });
  });

  it('says sold out, zero left, when the count passes the limit', async () => {
    const { ask } = setup({
      makeReader: () => Promise.resolve(readerOf(link({ count: 52 }))),
    });
    expect(await (await ask()).json()).toMatchObject({
      kind: 'known',
      count: 52,
      left: 0,
      soldOut: true,
    });
  });

  it('does not say sold out for an open link with places left', async () => {
    const { ask } = setup({
      makeReader: () => Promise.resolve(readerOf(link({ count: 49 }))),
    });
    expect(await (await ask()).json()).toMatchObject({
      left: 1,
      soldOut: false,
    });
  });

  it('says closed, and caches it, for a link closed by hand with places left', async () => {
    const { ask, cache } = setup({
      makeReader: () =>
        Promise.resolve(readerOf(link({ active: false, count: 10 }))),
    });
    const response = await ask();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      kind: 'closed',
      readAt: '2027-01-02T03:04:05.000Z',
    });
    expect(cache).toEqual([{ maxAge: 30 }]);
  });

  it('answers from the offline workshop with no key', async () => {
    const { ask, makeReader } = setup({
      offline: true,
      key: undefined,
      makeReader: undefined,
    });
    expect(makeReader).not.toHaveBeenCalled();
    const response = await ask();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      kind: 'known',
      limit: workshop.capacity,
      count: 0,
      left: workshop.capacity,
      soldOut: false,
      tier: 'standard',
      readAt: '2027-01-02T03:04:05.000Z',
    });
  });
});

describe('when the answer cannot be known', () => {
  const cases: [string, Partial<HandlerDeps>, string][] = [
    [
      'Stripe rejects',
      {
        makeReader: () =>
          Promise.resolve({ listLinks: () => Promise.reject(new Error('no')) }),
      },
      'stripe',
    ],
    [
      'the link data is malformed',
      {
        makeReader: () => Promise.resolve(readerOf(link({ count: null }))),
      },
      'malformed',
    ],
    [
      'there is no key',
      { makeReader: undefined, key: undefined, offline: false },
      'no-key',
    ],
    [
      'the content lookup throws',
      {
        findWorkshop: () => Promise.reject(new Error('content broke')),
      },
      'internal',
    ],
    [
      'building the reader throws',
      {
        makeReader: () => Promise.reject(new Error('reader broke')),
      },
      'internal',
    ],
  ];

  it.each(cases)(
    'answers 200 unknown, uncached, and logs why, when %s',
    async (_name, overrides, why) => {
      const { ask, cache, lines } = setup(overrides);
      const response = await ask();
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual(UNKNOWN);
      expect(cache).toEqual([false]);
      expect(lines).toEqual([
        { event: 'availability', outcome: 'unknown', reason: why },
      ]);
    },
  );

  it('answers 200 unknown for a workshop that does not exist, without asking Stripe', async () => {
    const { ask, cache, lines, makeReader } = setup();
    const response = await ask('no-such-workshop');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(UNKNOWN);
    expect(cache).toEqual([false]);
    expect(reason(lines)).toEqual(['unknown-workshop']);
    expect(makeReader).not.toHaveBeenCalled();
  });

  it('answers 200 unknown when the address has no slug', async () => {
    const { askWith, makeReader } = setup();
    const response = await askWith({});
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(UNKNOWN);
    expect(makeReader).not.toHaveBeenCalled();
  });

  it('keeps the key and error text out of the answer and the log', async () => {
    const key = fakeKey('rk_test_', 'LEAKCHECK1234567890');
    for (const overrides of [
      {
        makeReader: () =>
          Promise.resolve({
            listLinks: () => Promise.reject(new Error(`bad ${key}`)),
          }),
      },
      { findWorkshop: () => Promise.reject(new Error(`bad ${key}`)) },
    ] satisfies Partial<HandlerDeps>[]) {
      const { ask, lines } = setup({ key, ...overrides });
      const body = await (await ask()).text();
      const seen = body + JSON.stringify(lines);
      expect(seen).not.toContain('LEAKCHECK');
      expect(seen).not.toContain('rk_test_');
      expect(seen).not.toContain('bad ');
    }
  });
});

describe('a Stripe that never answers', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('gives 200 unknown within 5 seconds, uncached, and logs a timeout', async () => {
    const { ask, cache, lines } = setup({
      makeReader: () =>
        Promise.resolve({ listLinks: () => new Promise(() => undefined) }),
    });
    let answered: Response | undefined;
    void ask().then((response) => {
      answered = response;
    });
    await vi.advanceTimersByTimeAsync(5000);
    expect(answered?.status).toBe(200);
    expect(await answered?.json()).toEqual(UNKNOWN);
    expect(cache).toEqual([false]);
    expect(reason(lines)).toEqual(['timeout']);
  });
});
