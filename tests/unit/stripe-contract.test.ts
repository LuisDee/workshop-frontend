import { FakeStripe } from '../../src/stripe/fake';
import { gatewayContract } from '../contract/gateway-contract';

gatewayContract('FakeStripe', () => ({
  gateway: new FakeStripe(),
  ids: {
    product: 'contract-test-prod',
    lookupKey: 'contract-test-lk',
    couponId: 'contract-test-coupon',
    code: 'CONTRACTTEST',
  },
  cleanup: () => Promise.resolve(),
}));
