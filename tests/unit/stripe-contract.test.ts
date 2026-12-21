import { FakeStripe } from '../../src/stripe/fake';
import { gatewayContract } from '../contract/gateway-contract';

gatewayContract('FakeStripe', () => {
  const fake = new FakeStripe();
  return {
    gateway: fake,
    ids: {
      product: 'contract-test-prod',
      lookupKey: 'contract-test-lk',
      couponId: 'contract-test-coupon',
      code: 'CONTRACTTEST',
    },
    seedPromoCode: (names) => {
      const id = `promo_${names.couponId}`;
      fake.state.promos.set(id, {
        id,
        active: true,
        couponId: names.couponId,
        couponManaged: false,
        workshop: null,
        expiresAt: null,
        maxRedemptions: null,
        timesRedeemed: 0,
      });
      return Promise.resolve({ id });
    },
    cleanup: () => Promise.resolve(),
  };
});
