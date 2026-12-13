import type { Payments } from './types';

export const realPayments: Payments = {
  describe: () => ({ mode: 'real' }),
  checkoutUrl: () => Promise.reject(new Error('not built yet (task 6.1)')),
  availabilityUrl: (workshopSlug) => `/api/availability/${workshopSlug}`,
};
