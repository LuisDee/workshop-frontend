export interface CustomField {
  readonly key: string;
  readonly label: string;
  readonly type: string;
  readonly optional: boolean;
}

export interface LinkSettings {
  readonly redirectUrl: string;
  readonly inactiveMessage: string;
  readonly allowPromotionCodes: boolean;
  readonly automaticTax: false;
  readonly termsRequired: boolean;
  readonly paymentMethodTypes: readonly string[];
  readonly metadata: Readonly<Record<string, string>>;
  readonly nameRequired: true;
  readonly customerCreation: 'always';
  readonly paymentMetadata: Readonly<Record<string, string>>;
  readonly customFields: readonly CustomField[];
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

export interface TestBookingSpec {
  readonly enabled: boolean;
  readonly limit: number;
  readonly couponId: string;
  /** The promotion code expires at the workshop start, epoch seconds. */
  readonly promoExpiresAt: number;
  /** The clock of this run, epoch seconds, to tell an expired code from a switched-off one. */
  readonly asOf: number;
  readonly link: LinkSettings;
}

export type LinkRole = Tier | 'test';

export interface Desired {
  readonly product: { readonly id: string; readonly name: string };
  readonly workshop: string;
  readonly capacity: number;
  /** Refunded places the links sell again; see `placesReturned`. */
  readonly placesReturned?: number;
  readonly tiers: readonly TierSpec[];
  readonly testBooking: TestBookingSpec;
  readonly earlyEnds?: string;
  readonly earlyPlaces?: number;
  readonly generation?: string;
}

export interface ObservedProduct {
  id: string;
  name: string;
  active: boolean;
  generation?: string;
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
  /** Prices of any line items after the first; absent on a one-item link. */
  otherPriceIds?: readonly string[];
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
  nameRequired: boolean;
  customerCreation: string;
  paymentMetadata: Record<string, string>;
  customFields: readonly CustomField[];
}

export interface ObservedPromo {
  id: string;
  active: boolean;
  couponId: string;
  /** The promo's coupon carries managed_by=workshop-sync. False when not expanded. */
  couponManaged: boolean;
  expiresAt: number | null;
  maxRedemptions: number | null;
  timesRedeemed: number;
  /** The workshop key on the code's metadata, or null when it carries none. */
  workshop: string | null;
}

export interface ObservedCoupon {
  id: string;
  percentOff: number | null;
  appliesToProducts: readonly string[];
  maxRedemptions: number | null;
  timesRedeemed: number;
  valid: boolean;
  managed: boolean;
  /** The workshop key on the coupon's metadata, or null when it carries none. */
  workshop: string | null;
}

/** `unknown` when the key has no permission to read the bank list. */
export type BankOnFile = boolean | 'unknown';

/** The only account facts the live job prints: ids and yes/no, nothing personal. */
export interface AccountChecks {
  readonly id: string;
  readonly chargesEnabled: boolean;
  readonly payoutsEnabled: boolean;
  readonly businessName: string | null;
  readonly bankOnFile: BankOnFile;
}

export interface Observed {
  readonly product: ObservedProduct | undefined;
  readonly activePrices: readonly ObservedPrice[];
  readonly keyHolders: readonly ObservedPrice[];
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
  readonly nameRequired?: true;
  readonly customerCreation?: 'always';
  readonly paymentMetadata?: Readonly<Record<string, string>>;
  readonly customFields?: readonly CustomField[];
  readonly active?: boolean;
  readonly fixLineItem?: string;
}

export type Action =
  | {
      readonly kind: 'createProduct';
      readonly id: string;
      readonly name: string;
      readonly generation?: string;
    }
  | {
      readonly kind: 'updateProduct';
      readonly id: string;
      readonly from: string;
      readonly name: string;
      readonly reactivate?: true;
      readonly generation?: string;
      readonly fromGeneration?: string;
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
      readonly kind: 'setPromoActive';
      readonly promo: ObservedPromo;
      readonly active: boolean;
    }
  | {
      readonly kind: 'createCoupon';
      readonly id: string;
      readonly productId: string;
      readonly maxRedemptions: number;
      readonly workshop: string;
    }
  | { readonly kind: 'deleteCoupon'; readonly coupon: ObservedCoupon }
  | {
      readonly kind: 'createPromo';
      readonly couponId: string;
      readonly maxRedemptions: number;
      readonly expiresAt: number;
      readonly workshop: string;
    }
  | {
      readonly kind: 'createTestLink';
      readonly priceId: string | null;
      readonly priceLookupKey: string;
      readonly limit: number;
      readonly settings: LinkSettings;
    }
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
  | {
      readonly kind: 'deactivateLink';
      readonly link: ObservedLink;
      readonly retire?: string;
      readonly swap?: true;
    };

export interface Drift {
  readonly object: string;
  readonly field: string;
  readonly file: string;
  readonly stripe: string;
}
