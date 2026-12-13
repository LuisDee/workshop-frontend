export interface LinkSettings {
  readonly redirectUrl: string;
  readonly inactiveMessage: string;
  readonly allowPromotionCodes: boolean;
  readonly automaticTax: false;
  readonly termsRequired: boolean;
  readonly paymentMethodTypes: readonly string[];
  readonly metadata: Readonly<Record<string, string>>;
}

export interface EarlyBird {
  readonly couponId: string;
  readonly amountOff: number;
  readonly currency: string;
  readonly redeemBy: number;
  readonly code: string;
  readonly expiresAt: number;
}

export interface Desired {
  readonly product: { readonly id: string; readonly name: string };
  readonly price: {
    readonly amount: number;
    readonly currency: string;
    readonly lookupKey: string;
  };
  readonly link: LinkSettings & { readonly limit: number };
  readonly earlyBird?: EarlyBird;
}

export interface ObservedProduct {
  id: string;
  name: string;
  active: boolean;
}

export interface ObservedPrice {
  id: string;
  productId: string;
  amount: number | null;
  currency: string;
  lookupKey: string | null;
  active: boolean;
}

export interface ObservedLink {
  id: string;
  active: boolean;
  url: string;
  created: number;
  priceId: string;
  lineItemId: string;
  quantity: number;
  adjustableQuantityEnabled: boolean;
  limit: number | null;
  count: number;
  redirectUrl: string | null;
  inactiveMessage: string | null;
  allowPromotionCodes: boolean;
  automaticTax: boolean;
  termsRequired: boolean;
  paymentMethodTypes: readonly string[] | null;
  metadata: Record<string, string>;
}

export interface ObservedCoupon {
  id: string;
  amountOff: number | null;
  currency: string | null;
  redeemBy: number | null;
}

export interface ObservedPromo {
  id: string;
  code: string;
  active: boolean;
  couponId: string;
  expiresAt: number | null;
  workshop: string | null;
}

export interface Observed {
  readonly product: ObservedProduct | undefined;
  readonly activePrices: readonly ObservedPrice[];
  readonly priceHoldingKey: ObservedPrice | undefined;
  readonly links: readonly ObservedLink[];
  readonly coupon: ObservedCoupon | undefined;
  readonly promos: readonly ObservedPromo[];
}

export interface LinkChanges {
  readonly limit?: number;
  readonly redirectUrl?: string;
  readonly inactiveMessage?: string;
  readonly allowPromotionCodes?: boolean;
  readonly automaticTax?: false;
  readonly paymentMethodTypes?: readonly string[];
  readonly metadata?: Readonly<Record<string, string>>;
  readonly active?: boolean;
  readonly fixLineItem?: string;
}

export type Action =
  | {
      readonly kind: 'createProduct';
      readonly id: string;
      readonly name: string;
    }
  | {
      readonly kind: 'updateProduct';
      readonly id: string;
      readonly from: string;
      readonly name: string;
      readonly reactivate?: true;
    }
  | {
      readonly kind: 'createPrice';
      readonly productId: string;
      readonly amount: number;
      readonly currency: string;
      readonly lookupKey: string;
      readonly transferLookupKey: boolean;
    }
  | { readonly kind: 'deactivatePrice'; readonly price: ObservedPrice }
  | {
      readonly kind: 'createCoupon';
      readonly id: string;
      readonly amountOff: number;
      readonly currency: string;
      readonly redeemBy: number;
    }
  | { readonly kind: 'deleteCoupon'; readonly id: string }
  | { readonly kind: 'deactivatePromo'; readonly promo: ObservedPromo }
  | {
      readonly kind: 'createPromo';
      readonly code: string;
      readonly couponId: string;
      readonly expiresAt: number;
      readonly workshop: string;
    }
  | {
      readonly kind: 'createLink';
      readonly priceId: string | null;
      readonly limit: number;
      readonly carried: number;
      readonly settings: LinkSettings;
    }
  | {
      readonly kind: 'updateLink';
      readonly id: string;
      readonly changes: LinkChanges;
    }
  | { readonly kind: 'deactivateLink'; readonly link: ObservedLink };

export interface Drift {
  readonly object: string;
  readonly field: string;
  readonly file: string;
  readonly stripe: string;
}
