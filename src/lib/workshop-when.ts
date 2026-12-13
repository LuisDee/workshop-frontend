import { ADDRESS_TO_BE_CONFIRMED, type Workshop } from './content-schema';

export interface WorkshopWhen {
  date: string;
  startTime: string;
  endTime: string;
  zone: string;
  place: string;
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
  const { name, address } = workshop.venue;
  const unconfirmed = address.toLowerCase() === ADDRESS_TO_BE_CONFIRMED;
  return {
    date: day.format(at(workshop.start.epoch)),
    startTime: clock.format(at(workshop.start.epoch)),
    endTime: clock.format(at(workshop.end.epoch)),
    zone,
    place: unconfirmed
      ? `${name}, address to be confirmed`
      : `${name}, ${address}`,
  };
}
