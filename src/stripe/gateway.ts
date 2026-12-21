import type { LinkAtCheckout } from './link-setting';
import type {
  LinkChanges,
  LinkSettings,
  ObservedCoupon,
  ObservedLink,
  ObservedPrice,
  ObservedProduct,
  ObservedPromo,
  AccountChecks,
} from './model';

export interface NewLink extends LinkSettings {
  readonly priceId: string;
  readonly limit: number;
}

export interface StripeGateway {
  readonly writeCalls: number;
  account(): Promise<{ id: string }>;
  accountChecks(): Promise<AccountChecks>;
  getProduct(id: string): Promise<ObservedProduct | undefined>;
  createProduct(input: {
    id: string;
    name: string;
    generation?: string;
  }): Promise<{ id: string }>;
  updateProduct(
    id: string,
    input: { name: string; active: boolean; generation?: string },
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
  listProducts(): Promise<ObservedProduct[]>;
  setProductActive(id: string, active: boolean): Promise<void>;
  listCoupons(): Promise<ObservedCoupon[]>;
  listLinks(): Promise<ObservedLink[]>;
  createLink(input: NewLink): Promise<{ id: string }>;
  updateLink(id: string, changes: LinkChanges): Promise<void>;
  getCoupon(id: string): Promise<ObservedCoupon | undefined>;
  createCoupon(input: {
    id: string;
    productId: string;
    maxRedemptions: number;
    workshop: string;
  }): Promise<{ id: string }>;
  deleteCoupon(id: string): Promise<void>;
  listActivePromoCodes(): Promise<ObservedPromo[]>;
  listPromoCodes(filter: { coupon: string }): Promise<ObservedPromo[]>;
  createPromoCode(input: {
    couponId: string;
    maxRedemptions: number;
    expiresAt: number;
    workshop: string;
  }): Promise<{ id: string }>;
  setPromoCodeActive(id: string, active: boolean): Promise<void>;
  getLinkAtCheckout(): Promise<LinkAtCheckout>;
  switchLinkOff(
    configId: string,
    others: Readonly<Record<string, string>>,
  ): Promise<void>;
}

export type ReadGateway = Pick<
  StripeGateway,
  | 'account'
  | 'accountChecks'
  | 'getProduct'
  | 'listPrices'
  | 'listLinks'
  | 'getCoupon'
  | 'listActivePromoCodes'
  | 'listProducts'
  | 'listCoupons'
  | 'listPromoCodes'
  | 'getLinkAtCheckout'
>;

export function readOnly(gateway: StripeGateway): ReadGateway {
  return {
    account: () => gateway.account(),
    accountChecks: () => gateway.accountChecks(),
    getProduct: (id) => gateway.getProduct(id),
    listPrices: (filter) => gateway.listPrices(filter),
    listLinks: () => gateway.listLinks(),
    getCoupon: (id) => gateway.getCoupon(id),
    listActivePromoCodes: () => gateway.listActivePromoCodes(),
    listProducts: () => gateway.listProducts(),
    listCoupons: () => gateway.listCoupons(),
    listPromoCodes: (filter) => gateway.listPromoCodes(filter),
    getLinkAtCheckout: () => gateway.getLinkAtCheckout(),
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
