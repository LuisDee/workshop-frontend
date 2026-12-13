import { offlineBooking } from './offline';
import { realBooking } from './real';
import type { Booking } from './types';

export type { Booking } from './types';

const byMode = { offline: offlineBooking, real: realBooking } as const;

export function createBooking(offline: boolean): Booking {
  return byMode[offline ? 'offline' : 'real'];
}
