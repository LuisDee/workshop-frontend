export interface LinkSettings {
  readonly redirectUrl: string;
  readonly inactiveMessage: string;
  readonly allowPromotionCodes: boolean;
  readonly automaticTax: false;
  readonly termsRequired: boolean;
  readonly paymentMethodTypes: readonly string[];
  readonly metadata: Readonly<Record<string, string>>;
}

export const TIERS = ['early', 'standard'] as const;
export type Tier = (typeof TIERS)[number];

export interface TierSpec {
  readonly tier: Tier;
  readonly price: {
    readonly amount: number;
    readonly currency: string;
    readonly lookupKey: string;
  };
  readonly link: LinkSettings;
}

/** The standard tier is always wanted. The early tier is wanted until the cut-off. */
export interface Desired {
  readonly product: { readonly id: string; readonly name: string };
  /** The workshop's lookup key, written to every link as the `workshop` metadata. */
  readonly workshop: string;
  readonly capacity: number;
  readonly tiers: readonly TierSpec[];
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
  /** Prices that hold the lookup key of either tier, active or not. */
  readonly keyHolders: readonly ObservedPrice[];
  readonly links: readonly ObservedLink[];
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
  | { readonly kind: 'deactivatePromo'; readonly promo: ObservedPromo }
  | {
      readonly kind: 'createLink';
      readonly tier: Tier;
      readonly priceId: string | null;
      readonly priceLookupKey: string;
      readonly limit: number;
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
