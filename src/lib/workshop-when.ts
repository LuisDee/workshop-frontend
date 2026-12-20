import { ADDRESS_TO_BE_CONFIRMED, type Workshop } from './content-schema';

export interface WorkshopWhen {
  date: string;
  startTime: string;
  endTime: string;
  zone: string;
  place: string;
}

export function venuePlace(venue: Workshop['venue']): string {
  const { name, address } = venue;
  return address.toLowerCase() === ADDRESS_TO_BE_CONFIRMED
    ? `${name}, address to be confirmed`
    : `${name}, ${address}`;
}

export function venueLine(venue: Workshop['venue']): string {
  return venue.city === undefined ? venue.name : `${venue.name}, ${venue.city}`;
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
    zone,
    place: venuePlace(workshop.venue),
  };
}
