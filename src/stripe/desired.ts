import type { Workshop } from '../lib/content-schema';
import type { Desired } from './model';

export const WORKSHOP_METADATA_KEY = 'workshop';
export const CARRIED_SALES_KEY = 'carried_sales';
export const SUCCESS_PATH = '/thanks/';
export const CANCEL_PATH = '/cancelled/';

export function inactiveMessage(workshop: Pick<Workshop, 'title'>): string {
  return `Sorry, ${workshop.title} is sold out.`;
}

export type ReadTarget = Pick<Desired, 'product' | 'price' | 'earlyBird'>;

export function readTargetFrom(workshop: Workshop): ReadTarget {
  const lookupKey = workshop.stripeLookupKey;
  const currency = workshop.currency.toLowerCase();
  const base = {
    product: { id: `workshop-${workshop.slug}`, name: workshop.title },
    price: { amount: workshop.price, currency, lookupKey },
  };
  const early = workshop.earlyBird;
  if (early === undefined) return base;
  const amountOff = workshop.price - early.price;
  const redeemBy = early.deadline.epoch;
  return {
    ...base,
    earlyBird: {
      couponId: `${lookupKey}-early-${String(amountOff)}-${String(redeemBy)}`,
      amountOff,
      currency,
      redeemBy,
      code: `EARLY${workshop.start.at.slice(0, 10).replaceAll('-', '')}`,
      expiresAt: redeemBy,
    },
  };
}

export function desiredFrom(workshop: Workshop, siteUrl: string): Desired {
  const target = readTargetFrom(workshop);
  return {
    ...target,
    link: {
      limit: workshop.capacity,
      redirectUrl: `${siteUrl.replace(/\/+$/, '')}${SUCCESS_PATH}?session_id={CHECKOUT_SESSION_ID}`,
      inactiveMessage: inactiveMessage(workshop),
      allowPromotionCodes: workshop.earlyBird !== undefined,
      automaticTax: false,
      termsRequired: workshop.waiverRequired,
      paymentMethodTypes: [...new Set(workshop.paymentMethods)].sort(),
      metadata: { [WORKSHOP_METADATA_KEY]: workshop.stripeLookupKey },
    },
  };
}

export function buyUrl(linkUrl: string, code: string | undefined): string {
  if (code === undefined) return linkUrl;
  const url = new URL(linkUrl);
  url.searchParams.set('prefilled_promo_code', code);
  return url.toString();
}
