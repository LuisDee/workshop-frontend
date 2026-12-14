import type { Payments } from './types';

export const offlinePayments: Payments = {
  describe: () => ({ mode: 'offline' }),
  checkoutUrl: (workshopSlug, tier) =>
    Promise.resolve(`/offline/checkout/${workshopSlug}?tier=${tier}`),
  availabilityUrl: (workshopSlug) => `/offline/availability/${workshopSlug}`,
};
