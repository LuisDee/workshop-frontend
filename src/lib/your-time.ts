export interface YourTimeInput {
  startEpoch: number;
  endEpoch: number;
  venueZone: string;
  viewerZone: string;
}

const CLOCK: Intl.DateTimeFormatOptions = {
  hour: 'numeric',
  minute: '2-digit',
};

function dayAndClock(epoch: number, zone: string): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    ...CLOCK,
  }).format(epoch * 1000);
}

export const zoneAbbreviation = (zone: string, epoch: number): string =>
  new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'short' })
    .formatToParts(epoch * 1000)
    .find((part) => part.type === 'timeZoneName')?.value ?? zone;

/** "1 – 5 PM", or "11 AM – 1 PM" when the two ends sit on either side of noon. */
export function timeRange(
  startEpoch: number,
  endEpoch: number,
  zone: string,
): string {
  const parts = (epoch: number) => {
    const found = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      ...CLOCK,
    }).formatToParts(epoch * 1000);
    const get = (type: string) =>
      found.find((part) => part.type === type)?.value ?? '';
    const minute = get('minute');
    const hour = minute === '00' ? get('hour') : `${get('hour')}:${minute}`;
    return { clock: hour, period: get('dayPeriod') };
  };
  const from = parts(startEpoch);
  const to = parts(endEpoch);
  return from.period === to.period
    ? `${from.clock} – ${to.clock} ${to.period}`
    : `${from.clock} ${from.period} – ${to.clock} ${to.period}`;
}

/**
 * The visitor's own time for the workshop, or undefined when it reads the
 * same as in the venue's zone (the row is then not worth showing).
 */
export function yourTime(input: YourTimeInput): string | undefined {
  const { startEpoch, endEpoch, venueZone, viewerZone } = input;
  if (
    dayAndClock(startEpoch, venueZone) ===
      dayAndClock(startEpoch, viewerZone) &&
    dayAndClock(endEpoch, venueZone) === dayAndClock(endEpoch, viewerZone)
  ) {
    return undefined;
  }
  const range = `${timeRange(startEpoch, endEpoch, viewerZone)} ${zoneAbbreviation(viewerZone, startEpoch)}`;
  const dayThere = new Intl.DateTimeFormat('en-GB', {
    timeZone: venueZone,
    day: 'numeric',
    month: 'numeric',
  }).format(startEpoch * 1000);
  const dayHere = new Intl.DateTimeFormat('en-GB', {
    timeZone: viewerZone,
    day: 'numeric',
    month: 'numeric',
  }).format(startEpoch * 1000);
  if (dayThere === dayHere) return range;
  const label = new Intl.DateTimeFormat('en-GB', {
    timeZone: viewerZone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(startEpoch * 1000);
  return `${label}, ${range}`;
}
