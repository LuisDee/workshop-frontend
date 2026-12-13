import type { Instant } from './content-schema';
import { LOCALE } from './locale';

function formatter(zone: string) {
  return new Intl.DateTimeFormat(LOCALE, {
    timeZone: zone,
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  });
}

export function formatWhen(start: Instant, end: Instant): string {
  return formatter(start.zone).formatRange(
    start.epoch * 1000,
    end.epoch * 1000,
  );
}

export function formatInstant(instant: Instant): string {
  return formatter(instant.zone).format(instant.epoch * 1000);
}
