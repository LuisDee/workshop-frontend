import type { Booking } from './types';

export const offlineBooking: Booking = {
  describe: () => ({ mode: 'offline' }),
  bookingUrl: () => Promise.resolve('/offline/booking'),
};
