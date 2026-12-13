import type { Payments } from './types';

export const offlinePayments: Payments = {
  describe: () => ({ mode: 'offline' }),
  checkoutUrl: (workshopSlug) =>
    Promise.resolve(`/offline/checkout/${workshopSlug}`),
  availabilityUrl: (workshopSlug) => `/offline/availability/${workshopSlug}`,
};
