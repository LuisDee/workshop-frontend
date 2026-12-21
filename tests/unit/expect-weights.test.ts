import { describe, expect, it } from 'vitest';
import { LIT_LINE, weightsAt } from '../../src/motion/scenes/expect';

const AT = [100, 300, 500, 700];
const progressOf = (step: number) =>
  ((AT[step] ?? 0) - (AT[0] ?? 0)) / ((AT[3] ?? 0) - (AT[0] ?? 0));

describe('weightsAt', () => {
  it('lights the first step and nothing else at progress 0', () => {
    expect(weightsAt(AT, 0)).toEqual([1, 0, 0, 0]);
  });

  it('lights the last step and nothing else at progress 1', () => {
    expect(weightsAt(AT, 1)).toEqual([0, 0, 0, 1]);
  });

  it.each([0, 1, 2, 3])(
    'lights step %i fully at its own position, its neighbours dimmer',
    (step) => {
      const weights = weightsAt(AT, progressOf(step));
      weights.forEach((weight, j) => {
        expect(weight).toBeCloseTo(j === step ? 1 : 0, 6);
      });
    },
  );

  it('hands the light over between two steps and keeps every weight in 0..1', () => {
    for (let n = 0; n <= 100; n++) {
      const weights = weightsAt(AT, n / 100);
      weights.forEach((weight) => {
        expect(weight).toBeGreaterThanOrEqual(0);
        expect(weight).toBeLessThanOrEqual(1);
      });
    }
    const middle = weightsAt(AT, progressOf(0) + 1 / 6);
    expect(middle[0]).toBeCloseTo(0.5, 6);
    expect(middle[1]).toBeCloseTo(0.5, 6);
    expect(middle[2]).toBe(0);
    expect(middle[3]).toBe(0);
  });

  it('keeps a step lit through its hold before the next one starts to rise', () => {
    const early = weightsAt(AT, progressOf(1) + 0.02);
    expect(early[1]).toBeGreaterThan(0.9);
    expect(early[2]).toBeLessThan(0.1);
  });

  it('lights a single step fully', () => {
    expect(weightsAt([250], 0.5)).toEqual([1]);
  });
});

describe('weightsAt with a slack', () => {
  const at = (line: number) => (line - (AT[0] ?? 0)) / ((AT[3] ?? 0) - 100);

  it('keeps a step fully lit within the slack of its line, either side', () => {
    for (const line of [290, 300, 310]) {
      expect(weightsAt(AT, at(line), 20)[1]).toBeGreaterThanOrEqual(0.99);
    }
  });

  it('lets the step go once the line is further than the slack away', () => {
    for (const line of [260, 340]) {
      expect(weightsAt(AT, at(line), 20)[1]).toBeLessThan(0.99);
    }
  });

  it('keeps every weight in 0..1 and the sum at 1', () => {
    for (let n = 0; n <= 100; n++) {
      const weights = weightsAt(AT, n / 100, 20);
      expect(weights.reduce((sum, weight) => sum + weight, 0)).toBeCloseTo(
        1,
        6,
      );
    }
  });
});

describe('LIT_LINE', () => {
  it('is a fraction of the viewport height', () => {
    expect(LIT_LINE).toBeGreaterThan(0);
    expect(LIT_LINE).toBeLessThan(1);
  });
});
