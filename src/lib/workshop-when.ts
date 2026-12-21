import { ADDRESS_TO_BE_CONFIRMED, type Workshop } from './content-schema';
import { zoneAbbreviation } from './your-time';

export interface WorkshopWhen {
  date: string;
  startTime: string;
  endTime: string;
  zone: string;
  place: string;
}

const addressKnown = (venue: Workshop['venue']): boolean =>
  venue.address.toLowerCase() !== ADDRESS_TO_BE_CONFIRMED;

export function venueLine(venue: Workshop['venue']): string {
  if (addressKnown(venue)) return `${venue.name}, ${venue.address}`;
  return venue.city === undefined ? venue.name : `${venue.name}, ${venue.city}`;
}

export function venuePlace(venue: Workshop['venue']): string {
  return addressKnown(venue)
    ? venueLine(venue)
    : `${venueLine(venue)}, address to be confirmed`;
}

export function workshopWhen(workshop: Workshop): WorkshopWhen {
  const zone = workshop.start.zone;
  const day = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    dateStyle: 'full',
  });
  const clock = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    timeStyle: 'short',
  });
  const at = (epoch: number) => new Date(epoch * 1000);
  return {
    date: day.format(at(workshop.start.epoch)),
    startTime: clock.format(at(workshop.start.epoch)),
    endTime: clock.format(at(workshop.end.epoch)),
    zone: zoneAbbreviation(zone, workshop.start.epoch),
    place: venuePlace(workshop.venue),
  };
}
