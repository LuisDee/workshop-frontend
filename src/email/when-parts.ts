import type { Instant } from '../lib/content-schema';

export interface DateParts {
  readonly weekday: string;
  readonly month: string;
  readonly day: number;
  readonly suffix: string;
  readonly year: string;
}

export interface TimeParts {
  readonly range: string;
  readonly zone: string;
}

export function ordinalSuffix(day: number): string {
  if (day % 100 >= 11 && day % 100 <= 13) return 'th';
  switch (day % 10) {
    case 1:
      return 'st';
    case 2:
      return 'nd';
    case 3:
      return 'rd';
    default:
      return 'th';
  }
}

const parts = (
  instant: Instant,
  options: Intl.DateTimeFormatOptions,
): Map<string, string> =>
  new Map(
    new Intl.DateTimeFormat('en-US', {
      ...options,
      timeZone: instant.zone,
    })
      .formatToParts(instant.epoch * 1000)
      .map((part) => [part.type, part.value]),
  );

export function dateParts(start: Instant): DateParts {
  const p = parts(start, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
  const day = Number(p.get('day'));
  return {
    weekday: p.get('weekday') ?? '',
    month: p.get('month') ?? '',
    day,
    suffix: ordinalSuffix(day),
    year: p.get('year') ?? '',
  };
}

function clock(instant: Instant): string {
  const p = parts(instant, {
    hour: 'numeric',
    minute: '2-digit',
    hourCycle: 'h12',
  });
  const minute = p.get('minute') === '00' ? '' : `:${p.get('minute') ?? ''}`;
  return `${p.get('hour') ?? ''}${minute}${(p.get('dayPeriod') ?? '').toLowerCase()}`;
}

export function timeParts(start: Instant, end: Instant): TimeParts {
  const zone =
    parts(start, { timeZoneName: 'short' }).get('timeZoneName') ?? '';
  return { range: `${clock(start)} \u2013 ${clock(end)}`, zone };
}

export const mapsUrl = (address: string): string =>
  `https://maps.apple.com/?${new URLSearchParams({ q: address }).toString()}`;
