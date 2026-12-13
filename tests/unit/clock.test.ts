import { describe, expect, test } from 'vitest';
import { buildClock } from '../../src/lib/clock';

const fallback = new Date('2030-01-01T00:00:00Z');

describe('buildClock', () => {
  test('uses SOURCE_DATE_EPOCH seconds when it is set', () => {
    expect(buildClock('1798000000', fallback).getTime()).toBe(
      1_798_000_000_000,
    );
  });

  test.each([undefined, ''])('falls back to the real clock for %j', (value) => {
    expect(buildClock(value, fallback)).toBe(fallback);
  });

  test.each(['abc', '12.5', '-1', '1e9', ' 5'])('refuses %j', (value) => {
    expect(() => buildClock(value, fallback)).toThrow(/SOURCE_DATE_EPOCH/);
  });
});
