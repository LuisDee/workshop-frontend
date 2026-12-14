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
      const id = `promo_${names.code}`;
      fake.state.promos.set(id, {
        id,
        code: names.code,
        active: true,
        couponId: names.couponId,
        expiresAt: null,
        workshop: 'contract-test',
      });
      return Promise.resolve({ id });
    },
    cleanup: () => Promise.resolve(),
  };
});
