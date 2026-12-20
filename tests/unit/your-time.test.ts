import { describe, expect, test } from 'vitest';
import { timeRange, yourTime } from '../../src/lib/your-time';

// 2027-01-23 1 PM to 5 PM in Los Angeles.
const START = 1_800_738_000;
const END = 1_800_752_400;
const LA = 'America/Los_Angeles';

const from = (viewerZone: string) =>
  yourTime({ startEpoch: START, endEpoch: END, venueZone: LA, viewerZone });

describe('timeRange', () => {
  test('one period is written once', () => {
    expect(timeRange(START, END, LA)).toBe('1 – 5 PM');
  });

  test('a range across noon keeps both periods', () => {
    expect(timeRange(START - 2 * 3600, START + 3600, LA)).toBe('11 AM – 2 PM');
  });

  test('minutes show when they are not zero', () => {
    expect(timeRange(START + 1800, END + 1800, LA)).toBe('1:30 – 5:30 PM');
  });
});

describe('yourTime', () => {
  test('is nothing for a visitor in the venue zone', () => {
    expect(from(LA)).toBeUndefined();
  });

  test('is nothing for another zone that reads the same', () => {
    expect(from('America/Vancouver')).toBeUndefined();
  });

  test('is the visitor clock, with the zone name', () => {
    expect(from('America/New_York')).toBe('4 – 8 PM EST');
  });

  test('names the day when it differs from the venue day', () => {
    expect(from('Europe/London')).toBe('9 PM – 1 AM GMT');
    expect(from('Asia/Tokyo')).toBe('Sun 24 Jan, 6 – 10 AM GMT+9');
  });
});
