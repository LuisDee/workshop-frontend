import { expect, test } from 'vitest';
import {
  expectDuration,
  expectStepMiddle,
  GLOW_SECONDS,
  STEP_SECONDS,
  TAIL_SECONDS,
} from '../../src/lib/expect-timing';

test('the scene lasts one step gap per step after the first, then the glow and the tail', () => {
  expect(STEP_SECONDS).toBe(3);
  expect(GLOW_SECONDS).toBe(1.2);
  expect(TAIL_SECONDS).toBe(1.6);
  expect(expectDuration(1)).toBeCloseTo(2.8, 10);
  expect(expectDuration(4)).toBeCloseTo(11.8, 10);
});

test('each step middle is its share of the scene, rounded to three places', () => {
  expect(expectStepMiddle(0, 4)).toBe(0.127);
  expect(expectStepMiddle(1, 4)).toBe(0.381);
  expect(expectStepMiddle(3, 4)).toBe(0.89);
});

test('step middles rise in order and stay inside the scene', () => {
  const middles = [0, 1, 2, 3, 4].map((index) => expectStepMiddle(index, 5));
  expect(middles).toEqual([...middles].sort((a, b) => a - b));
  expect(middles[0]).toBeGreaterThan(0);
  expect(middles[4]).toBeLessThan(1);
});
