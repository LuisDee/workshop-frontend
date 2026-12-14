import { fc, test } from '@fast-check/vitest';
import { describe, expect, it } from 'vitest';
import {
  FRESH_MS,
  availabilityLine,
  availabilityText,
  staleAt,
} from '../../src/lib/availability-line';

const NOW = 1_000_000;

const known = (
  limit: number,
  count: number,
  fetchedAt = NOW,
  readAtMs = fetchedAt,
) => ({
  places: {
    kind: 'known' as const,
    limit,
    count,
    left: Math.max(0, limit - count),
    soldOut: count >= limit,
    readAt: new Date(readAtMs).toISOString(),
  },
  fetchedAt,
});

describe('what the page may promise (docs/decisions/capacity.md)', () => {
  it('says limited places when there is no read', () => {
    expect(availabilityLine(undefined, NOW)).toEqual({ kind: 'limited' });
  });

  it('says limited places when the read was unknown', () => {
    expect(
      availabilityLine({ places: { kind: 'unknown' }, fetchedAt: NOW }, NOW),
    ).toEqual({ kind: 'limited' });
  });

  it('shows the places left from a fresh known read', () => {
    expect(availabilityLine(known(20, 14), NOW)).toEqual({
      kind: 'left',
      left: 6,
    });
  });

  it('says sold out only when a fresh known read has count at the limit', () => {
    expect(availabilityLine(known(20, 20), NOW)).toEqual({ kind: 'sold-out' });
    expect(availabilityLine(known(20, 25), NOW)).toEqual({ kind: 'sold-out' });
    expect(availabilityLine(known(20, 19), NOW)).toEqual({
      kind: 'left',
      left: 1,
    });
  });

  it('a read exactly 30 seconds old is still fresh and one millisecond more is not', () => {
    expect(FRESH_MS).toBe(30_000);
    expect(availabilityLine(known(20, 14, NOW - 30_000), NOW).kind).toBe(
      'left',
    );
    expect(availabilityLine(known(20, 14, NOW - 30_001), NOW)).toEqual({
      kind: 'limited',
    });
  });

  it('a stale read never says sold out', () => {
    expect(availabilityLine(known(20, 20, NOW - 30_001), NOW)).toEqual({
      kind: 'limited',
    });
  });

  it('a read fetched in the future is not trusted', () => {
    expect(availabilityLine(known(20, 14, NOW + 1), NOW)).toEqual({
      kind: 'limited',
    });
  });

  it('a server read older than 30 seconds is limited even when the fetch is fresh', () => {
    expect(availabilityLine(known(20, 14, NOW, NOW - 30_000), NOW).kind).toBe(
      'left',
    );
    expect(availabilityLine(known(20, 14, NOW, NOW - 30_001), NOW)).toEqual({
      kind: 'limited',
    });
    expect(availabilityLine(known(20, 20, NOW, NOW - 30_001), NOW)).toEqual({
      kind: 'limited',
    });
  });

  it('a server read stamped up to 5 seconds ahead is clock skew, more is not trusted', () => {
    expect(availabilityLine(known(20, 14, NOW, NOW + 5_000), NOW).kind).toBe(
      'left',
    );
    expect(availabilityLine(known(20, 14, NOW, NOW + 5_001), NOW)).toEqual({
      kind: 'limited',
    });
    expect(availabilityLine(known(20, 20, NOW, NOW + 5_001), NOW)).toEqual({
      kind: 'limited',
    });
  });

  it('a read time that is not a date is limited', () => {
    const read = known(20, 14);
    expect(
      availabilityLine(
        { ...read, places: { ...read.places, readAt: 'yesterday' } },
        NOW,
      ),
    ).toEqual({ kind: 'limited' });
  });

  it('says what the payload says: the left count and the sold out flag', () => {
    const read = known(20, 14);
    expect(
      availabilityLine({ ...read, places: { ...read.places, left: 3 } }, NOW),
    ).toEqual({ kind: 'left', left: 3 });
  });
});

describe('a link closed by hand', () => {
  const closed = (fetchedAt = NOW, readAtMs = fetchedAt) => ({
    places: {
      kind: 'closed' as const,
      readAt: new Date(readAtMs).toISOString(),
    },
    fetchedAt,
  });

  it('reads as sold out when fresh', () => {
    expect(availabilityLine(closed(), NOW)).toEqual({ kind: 'sold-out' });
  });

  it('follows the same freshness and skew rules as a known read', () => {
    expect(availabilityLine(closed(NOW - 30_000), NOW).kind).toBe('sold-out');
    expect(availabilityLine(closed(NOW - 30_001), NOW)).toEqual({
      kind: 'limited',
    });
    expect(availabilityLine(closed(NOW + 1), NOW)).toEqual({ kind: 'limited' });
    expect(availabilityLine(closed(NOW, NOW - 30_001), NOW)).toEqual({
      kind: 'limited',
    });
    expect(availabilityLine(closed(NOW, NOW + 5_000), NOW).kind).toBe(
      'sold-out',
    );
    expect(availabilityLine(closed(NOW, NOW + 5_001), NOW)).toEqual({
      kind: 'limited',
    });
  });

  it('goes stale when the server read does, not only the fetch', () => {
    expect(staleAt(closed(NOW, NOW - 10_000))).toBe(NOW + 20_000);
    expect(staleAt(closed())).toBe(NOW + 30_000);
  });
});

describe('the words the visitor reads', () => {
  it('each line has its text', () => {
    expect(availabilityText({ kind: 'limited' })).toBe('Limited places');
    expect(availabilityText({ kind: 'left', left: 6 })).toBe('6 places left');
    expect(availabilityText({ kind: 'left', left: 1 })).toBe('1 place left');
    expect(availabilityText({ kind: 'sold-out' })).toBe('Sold out');
  });
});

const places = fc.integer({ min: 1, max: 5000 });
const sold = fc.integer({ min: 0, max: 5000 });
const freshAges = fc.integer({ min: 0, max: FRESH_MS });
const staleAges = fc.oneof(
  fc.integer({ min: FRESH_MS + 1, max: 10 ** 9 }),
  fc.integer({ min: -(10 ** 9), max: -1 }),
);

describe('properties', () => {
  test.prop([places, sold, freshAges])(
    'a fresh known read with places left shows limit minus count',
    (left, count, age) => {
      expect(
        availabilityLine(known(count + left, count, NOW - age), NOW),
      ).toEqual({ kind: 'left', left });
    },
  );

  test.prop([places, sold, freshAges])(
    'a fresh known read at or over the limit says sold out',
    (limit, extra, age) => {
      expect(
        availabilityLine(known(limit, limit + extra, NOW - age), NOW),
      ).toEqual({ kind: 'sold-out' });
    },
  );

  test.prop([places, sold, staleAges])(
    'a stale or future read is limited places whatever the count',
    (limit, count, age) => {
      expect(availabilityLine(known(limit, count, NOW - age), NOW)).toEqual({
        kind: 'limited',
      });
    },
  );

  test.prop([fc.integer({ min: -(10 ** 9), max: 10 ** 9 })])(
    'an unknown read is limited places at any age',
    (age) => {
      expect(
        availabilityLine(
          { places: { kind: 'unknown' }, fetchedAt: NOW - age },
          NOW,
        ),
      ).toEqual({ kind: 'limited' });
    },
  );
});

describe('when a shown read stops being fresh', () => {
  it('goes limited exactly when the read turns 30 s old, even if it arrived late', () => {
    const read = known(50, 50, NOW, NOW - 29_000);
    const at = staleAt(read);
    expect(availabilityLine(read, at - 1).kind).toBe('sold-out');
    expect(availabilityLine(read, at + 1).kind).toBe('limited');
  });
});
