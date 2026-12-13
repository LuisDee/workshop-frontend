import type { PortMode } from '../payments/types';

export interface Booking {
  describe(): { mode: PortMode };
  bookingUrl(): Promise<string>;
}
