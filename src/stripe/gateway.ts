import type {
  LinkChanges,
  LinkSettings,
  ObservedCoupon,
  ObservedLink,
  ObservedPrice,
  ObservedPromo,
} from './model';

export interface NewLink extends LinkSettings {
  readonly priceId: string;
  readonly limit: number;
}

export interface StripeGateway {
  readonly writeCalls: number;
  account(): Promise<{ id: string }>;
  getProduct(id: string): Promise<{ id: string; name: string } | undefined>;
  createProduct(input: { id: string; name: string }): Promise<{ id: string }>;
  updateProduct(id: string, input: { name: string }): Promise<void>;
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
  listActivePromoCodes(): Promise<ObservedPromo[]>;
  createPromoCode(input: {
    code: string;
    couponId: string;
    expiresAt: number;
    workshop: string;
  }): Promise<{ id: string }>;
  deactivatePromoCode(id: string): Promise<void>;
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
