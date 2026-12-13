export function buildClock(
  sourceDateEpoch: string | undefined,
  fallback: Date,
): Date {
  if (sourceDateEpoch === undefined || sourceDateEpoch === '') {
    return fallback;
  }
  if (!/^\d+$/.test(sourceDateEpoch)) {
    throw new Error(
      `SOURCE_DATE_EPOCH must be whole seconds, got "${sourceDateEpoch}"`,
    );
  }
  return new Date(Number(sourceDateEpoch) * 1000);
}
