import type { LinkAtCheckout } from './link-setting';
import type {
  LinkChanges,
  LinkSettings,
  ObservedLink,
  ObservedCoupon,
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
  listActivePromoCodes(): Promise<ObservedPromo[]>;
  deactivatePromoCode(id: string): Promise<void>;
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
  | 'listActivePromoCodes'
  | 'listProducts'
  | 'listCoupons'
  | 'getLinkAtCheckout'
>;

export function readOnly(gateway: StripeGateway): ReadGateway {
  return {
    account: () => gateway.account(),
    accountChecks: () => gateway.accountChecks(),
    getProduct: (id) => gateway.getProduct(id),
    listPrices: (filter) => gateway.listPrices(filter),
    listLinks: () => gateway.listLinks(),
    listActivePromoCodes: () => gateway.listActivePromoCodes(),
    listProducts: () => gateway.listProducts(),
    listCoupons: () => gateway.listCoupons(),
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
