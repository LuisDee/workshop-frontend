import { priceAt } from '../lib/price';
import type { Payments } from './types';

export const offlinePayments: Payments = {
  offer: async (workshop, now) => {
    const standard = await offlinePayments.checkoutUrl(
      workshop.slug,
      'standard',
    );
    return priceAt(workshop, now).tier === 'early'
      ? {
          tier: 'early',
          href: await offlinePayments.checkoutUrl(workshop.slug, 'early'),
          standard,
        }
      : { tier: 'standard', href: standard };
  },
  describe: () => ({ mode: 'offline' }),
  checkoutUrl: (workshopSlug, tier) =>
    Promise.resolve(`/offline/checkout/${workshopSlug}?tier=${tier}`),
  availabilityUrl: (workshopSlug) => `/offline/availability/${workshopSlug}`,
};
