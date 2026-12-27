import { describe, expect, it } from 'vitest';
import { parsePlaces } from '../../src/availability/parse';

const READ_AT = '2026-12-13T10:00:00.000Z';

const body = (over: Record<string, unknown> = {}) => ({
  kind: 'known',
  limit: 20,
  count: 14,
  left: 6,
  soldOut: false,
  readAt: READ_AT,
  ...over,
});

describe('what the page accepts from the availability address', () => {
  it.each(['early', 'standard'])('accepts %s on a sellable answer', (tier) => {
    expect(parsePlaces(body({ tier }))).toEqual(body({ tier }));
  });

  it('accepts a consistent known answer', () => {
    expect(parsePlaces(body())).toEqual(body());
  });

  it('accepts a full link: left 0 and sold out', () => {
    const full = body({ count: 20, left: 0, soldOut: true });
    expect(parsePlaces(full)).toEqual(full);
  });

  it('accepts an oversold count: left stays 0', () => {
    const over = body({ count: 23, left: 0, soldOut: true });
    expect(parsePlaces(over)).toEqual(over);
  });

  it.each([
    ['a left that is not limit minus count', { left: 5 }],
    [
      'a left that is not floored at zero',
      { count: 23, left: -3, soldOut: true },
    ],
    ['sold out true with places left', { soldOut: true }],
    ['sold out false at the limit', { count: 20, left: 0, soldOut: false }],
    ['a read time that is not a date', { readAt: 'later' }],
    ['a missing read time', { readAt: undefined }],
    ['a missing left', { left: undefined }],
    ['a missing sold out flag', { soldOut: undefined }],
    ['a count that is a string', { count: '14' }],
    ['a negative limit', { limit: -1 }],
    ['an unknown tier', { tier: 'test' }],
    [
      'a tier on a sellout',
      { tier: 'early', soldOut: true, count: 20, left: 0 },
    ],
    ['a fractional count', { count: 1.5 }],
  ])('answers unknown for %s', (_name, over) => {
    expect(parsePlaces(body(over))).toEqual({ kind: 'unknown' });
  });

  it('accepts a closed answer with a read time', () => {
    const closed = { kind: 'closed', readAt: READ_AT };
    expect(parsePlaces(closed)).toEqual(closed);
    expect(parsePlaces({ ...closed, extra: 1 })).toEqual(closed);
  });

  it.each([
    ['a tier', { kind: 'closed', tier: 'early', readAt: READ_AT }],
    ['no read time', { kind: 'closed' }],
    ['a read time that is not a date', { kind: 'closed', readAt: 'later' }],
    ['a read time that is a number', { kind: 'closed', readAt: 5 }],
  ])('answers unknown for a closed answer with %s', (_name, input) => {
    expect(parsePlaces(input)).toEqual({ kind: 'unknown' });
  });

  it('answers unknown for an unknown answer and for junk', () => {
    expect(parsePlaces({ kind: 'unknown' })).toEqual({ kind: 'unknown' });
    expect(parsePlaces(null)).toEqual({ kind: 'unknown' });
    expect(parsePlaces('x')).toEqual({ kind: 'unknown' });
  });
});
