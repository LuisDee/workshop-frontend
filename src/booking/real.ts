import type { Booking } from './types';

export const realBooking: Booking = {
  describe: () => ({ mode: 'real' }),
  bookingUrl: () => Promise.reject(new Error('not built yet (task 6.10)')),
};
