import type {
  LinkChanges,
  LinkSettings,
  ObservedCoupon,
  ObservedLink,
  ObservedPrice,
  ObservedProduct,
  ObservedPromo,
} from './model';

export interface NewLink extends LinkSettings {
  readonly priceId: string;
  readonly limit: number;
}

export interface StripeGateway {
  readonly writeCalls: number;
  account(): Promise<{ id: string }>;
  getProduct(id: string): Promise<ObservedProduct | undefined>;
  createProduct(input: { id: string; name: string }): Promise<{ id: string }>;
  updateProduct(
    id: string,
    input: { name: string; active: boolean },
  ): Promise<void>;
  listPrices(filter: {
    product?: string;
    lookupKey?: string;
    active?: boolean;
  }): Promise<ObservedPrice[]>;
  createPrice(input: {
    productId: string;
    amount: number;
    currency: string;
    lookupKey: string;
    transferLookupKey: boolean;
  }): Promise<{ id: string }>;
  setPriceActive(id: string, active: boolean): Promise<void>;
  listLinks(): Promise<ObservedLink[]>;
  createLink(input: NewLink): Promise<{ id: string }>;
  updateLink(id: string, changes: LinkChanges): Promise<void>;
  getCoupon(id: string): Promise<ObservedCoupon | undefined>;
  createCoupon(input: {
    id: string;
    amountOff: number;
    currency: string;
    redeemBy: number;
  }): Promise<{ id: string }>;
  deleteCoupon(id: string): Promise<void>;
  listActivePromoCodes(): Promise<ObservedPromo[]>;
  createPromoCode(input: {
    code: string;
    couponId: string;
    expiresAt: number;
    workshop: string;
  }): Promise<{ id: string }>;
  deactivatePromoCode(id: string): Promise<void>;
}

export type ReadGateway = Pick<
  StripeGateway,
  | 'account'
  | 'getProduct'
  | 'listPrices'
  | 'listLinks'
  | 'getCoupon'
  | 'listActivePromoCodes'
>;

export function readOnly(gateway: StripeGateway): ReadGateway {
  return {
    account: () => gateway.account(),
    getProduct: (id) => gateway.getProduct(id),
    listPrices: (filter) => gateway.listPrices(filter),
    listLinks: () => gateway.listLinks(),
    getCoupon: (id) => gateway.getCoupon(id),
    listActivePromoCodes: () => gateway.listActivePromoCodes(),
  };
}

export class StripePermissionDenied extends Error {
  constructor(
    readonly call: string,
    detail: string,
  ) {
    super(`Stripe refused ${call}: ${detail}`);
    this.name = 'StripePermissionDenied';
  }
}
