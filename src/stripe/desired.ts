import type { Workshop } from '../lib/content-schema';
import { priceAt } from '../lib/price';
import { isSelling, saleStateOf } from '../lib/sale-state';
import type {
  CustomField,
  Desired,
  LinkSettings,
  ObservedLink,
  Tier,
  TierSpec,
} from './model';

export const WORKSHOP_METADATA_KEY = 'workshop';
export const TIER_METADATA_KEY = 'tier';
export const EARLY_ENDED_KEY = 'early_ended';
export const EARLY_SETTLED_KEY = 'early_settled';
export const GENERATION_KEY = 'generation';
/** An account setting, not a workshop fact: the sync switches Link quick-pay off at Checkout. */
export const LINK_AT_CHECKOUT = 'off' as const;
export const SUCCESS_PATH = '/thanks/';
export const CANCEL_PATH = '/cancelled/';

export const EARLY_ENDED_MESSAGE =
  'This early-bird link is closed. See the workshop page for the current price and places.';

export function inactiveMessage(workshop: Pick<Workshop, 'title'>): string {
  return `Sorry, ${workshop.title} is sold out.`;
}

export type ReadTarget = Pick<Desired, 'product' | 'workshop'>;

export function readTargetFrom(workshop: Workshop): ReadTarget {
  return {
    product: { id: `workshop-${workshop.slug}`, name: workshop.title },
    workshop: workshop.stripeLookupKey,
  };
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

export function tierOfLink(link: Pick<ObservedLink, 'metadata'>): Tier {
  return link.metadata[TIER_METADATA_KEY] === 'early' ? 'early' : 'standard';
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
  return {
    product: { id: `workshop-${workshop.slug}`, name: workshop.title },
    workshop: key,
    capacity: workshop.capacity,
    tiers,
    ...(workshop.earlyBird === undefined
      ? {}
      : { earlyEnds: String(workshop.earlyBird.deadline.epoch) }),
  };
}
