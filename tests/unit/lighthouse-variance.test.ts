import { expect, test } from 'vitest';
import {
  bootstrapExceedRate,
  median,
  percentile,
  toRun,
} from '../../scripts/lighthouse-variance.mjs';

test('median of an odd count is the middle value, of an even count the mean of the middle two', () => {
  expect(median([5, 1, 3])).toBe(3);
  expect(median([4, 1, 3, 2])).toBe(2.5);
});

test('p95 of 30 runs is the 29th smallest', () => {
  const runs = Array.from({ length: 30 }, (_, i) => i + 1);
  expect(percentile(runs, 0.95)).toBe(29);
});

test('a budget above every run is never exceeded and one below every run always is', () => {
  const runs = [600, 605, 610, 615, 620];
  expect(bootstrapExceedRate(runs, 700, 5, 1000)).toBe(0);
  expect(bootstrapExceedRate(runs, 500, 5, 1000)).toBe(1);
});

test('one slow run in ten sometimes drags a median of five over the budget', () => {
  const runs = [1, 1, 1, 1, 1, 1, 1, 1, 1, 100];
  const rate = bootstrapExceedRate(runs, 50, 5, 10_000);
  expect(rate).toBeGreaterThan(0.005);
  expect(rate).toBeLessThan(0.02);
});

test('a report is read into the transferred bytes of script, media and image, and zero for a type the page lacks', () => {
  const run = toRun({
    audits: {
      'largest-contentful-paint': { numericValue: 600 },
      'resource-summary': {
        details: {
          items: [
            { resourceType: 'script', size: 900, transferSize: 300 },
            { resourceType: 'media', size: 5000, transferSize: 4000 },
          ],
        },
      },
    },
  });
  expect(run).toEqual({
    lcp: 600,
    cls: 0,
    tbt: 0,
    scriptBytes: 300,
    mediaBytes: 4000,
    imageBytes: 0,
  });
});
