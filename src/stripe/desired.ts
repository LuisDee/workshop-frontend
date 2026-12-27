import type { AppEnvironment } from '../env/guard';
import type { Workshop } from '../lib/content-schema';
import { priceAt } from '../lib/price';
import { isSelling, saleStateOf } from '../lib/sale-state';
import type {
  CustomField,
  Desired,
  LinkRole,
  LinkSettings,
  ObservedLink,
  Tier,
  TierSpec,
  TestBookingSpec,
} from './model';

export const WORKSHOP_METADATA_KEY = 'workshop';
export const TIER_METADATA_KEY = 'tier';
export const EARLY_ENDED_KEY = 'early_ended';
export const EARLY_SETTLED_KEY = 'early_settled';
export const MANAGED_BY_KEY = 'managed_by';
export const MANAGED_BY_VALUE = 'workshop-sync';
export const TEST_METADATA_KEY = 'test_booking';
export const GENERATION_KEY = 'generation';
export const LINK_AT_CHECKOUT = 'off' as const;
export const SUCCESS_PATH = '/thanks/';
export const CANCEL_PATH = '/cancelled/';

export const EARLY_ENDED_MESSAGE =
  'This early-bird link is closed. See the workshop page for the current price and places.';

export const TEST_INACTIVE_MESSAGE = 'This test link is closed.';

export function inactiveMessage(workshop: Pick<Workshop, 'title'>): string {
  return `Sorry, ${workshop.title} is sold out.`;
}

export interface ReadTarget extends Pick<Desired, 'product' | 'workshop'> {
  readonly testBooking: Pick<TestBookingSpec, 'couponId'>;
}

export function readTargetFrom(workshop: Workshop): ReadTarget {
  return {
    product: { id: productIdOf(workshop.slug), name: workshop.title },
    workshop: workshop.stripeLookupKey,
    testBooking: {
      couponId: testCouponId(
        workshop.stripeLookupKey,
        workshop.testBooking.limit,
      ),
    },
  };
}

export function productIdOf(slug: string): string {
  return `workshop-${slug}`;
}

export const INSTAGRAM_FIELD: CustomField = {
  key: 'instagram',
  label: 'Instagram handle',
  type: 'text',
  optional: true,
};

export function checkoutCollection(
  workshopKey: string,
): Pick<
  LinkSettings,
  'nameRequired' | 'customerCreation' | 'paymentMetadata' | 'customFields'
> {
  return {
    nameRequired: true,
    customerCreation: 'always',
    paymentMetadata: { [WORKSHOP_METADATA_KEY]: workshopKey },
    customFields: [INSTAGRAM_FIELD],
  };
}

export function tierLookupKey(workshopKey: string, tier: Tier): string {
  return tier === 'early' ? `${workshopKey}-early` : workshopKey;
}

export function roleOfLink(link: Pick<ObservedLink, 'metadata'>): LinkRole {
  if (link.metadata[TEST_METADATA_KEY] === 'true') return 'test';
  return link.metadata[TIER_METADATA_KEY] === 'early' ? 'early' : 'standard';
}

export function isPublicLink(
  link: Pick<ObservedLink, 'metadata'>,
  workshopKey: string,
): boolean {
  return (
    link.metadata[WORKSHOP_METADATA_KEY] === workshopKey &&
    roleOfLink(link) !== 'test'
  );
}

export function testCouponId(workshopKey: string, limit: number): string {
  return `test-${workshopKey}-${String(limit)}`;
}

export function tierOf(desired: Desired, tier: Tier): TierSpec | undefined {
  return desired.tiers.find((t) => t.tier === tier);
}

export function siteBase(siteUrl: string): string {
  return siteUrl.replace(/\/+$/, '');
}

export function desiredFrom(
  workshop: Workshop,
  siteUrl: string,
  now: Date,
): Desired {
  const key = workshop.stripeLookupKey;
  const currency = workshop.currency.toLowerCase();
  const quote = priceAt(workshop, now);
  const shared = {
    redirectUrl: `${siteBase(siteUrl)}${SUCCESS_PATH}?session_id={CHECKOUT_SESSION_ID}`,
    allowPromotionCodes: false,
    automaticTax: false,
    termsRequired: workshop.waiverRequired,
    paymentMethodTypes: [...new Set(workshop.paymentMethods)].sort(),
    ...checkoutCollection(key),
  } as const;
  const spec = (
    tier: Tier,
    amount: number,
    inactiveMessage: string,
  ): TierSpec => ({
    tier,
    price: { amount, currency, lookupKey: tierLookupKey(key, tier) },
    link: {
      ...shared,
      inactiveMessage,
      metadata: { [WORKSHOP_METADATA_KEY]: key, [TIER_METADATA_KEY]: tier },
    },
  });
  const tiers: TierSpec[] = [];
  if (isSelling(saleStateOf(workshop, now))) {
    if (quote.tier === 'early') {
      tiers.push(spec('early', quote.amount, EARLY_ENDED_MESSAGE));
    }
    tiers.push(spec('standard', workshop.price, inactiveMessage(workshop)));
  }
  const selling = isSelling(saleStateOf(workshop, now));
  const testBooking: TestBookingSpec = {
    enabled: workshop.testBooking.enabled && selling,
    limit: workshop.testBooking.limit,
    couponId: testCouponId(key, workshop.testBooking.limit),
    promoExpiresAt: workshop.start.epoch,
    asOf: Math.floor(now.getTime() / 1000),
    link: {
      ...shared,
      allowPromotionCodes: true,
      inactiveMessage: TEST_INACTIVE_MESSAGE,
      metadata: { [WORKSHOP_METADATA_KEY]: key, [TEST_METADATA_KEY]: 'true' },
    },
  };
  return {
    product: { id: productIdOf(workshop.slug), name: workshop.title },
    workshop: key,
    capacity: workshop.capacity,
    ...(workshop.earlyBird?.places === undefined
      ? {}
      : { earlyPlaces: workshop.earlyBird.places }),
    tiers,
    testBooking,
    ...(workshop.earlyBird === undefined
      ? {}
      : { earlyEnds: String(workshop.earlyBird.deadline.epoch) }),
  };
}

/**
 * The refunded places the links sell again. Only the live account returns
 * them, because only the live account saw those refunds.
 */
export function placesReturnedOn(
  workshop: Workshop,
  environment: AppEnvironment,
): { readonly placesReturned?: number } {
  const returned = workshop.livePlacesReturned ?? 0;
  return environment === 'production' && returned > 0
    ? { placesReturned: returned }
    : {};
}
