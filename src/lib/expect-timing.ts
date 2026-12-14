export const STEP_SECONDS = 3;
export const GLOW_SECONDS = 1.2;
export const TAIL_SECONDS = 1.6;

export function expectDuration(steps: number): number {
  return (steps - 1) * STEP_SECONDS + GLOW_SECONDS + TAIL_SECONDS;
}

export function expectStepMiddle(index: number, steps: number): number {
  const progress =
    (index * STEP_SECONDS + STEP_SECONDS / 2) / expectDuration(steps);
  return Math.round(progress * 1000) / 1000;
}
