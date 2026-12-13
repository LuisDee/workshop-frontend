import { CARRIED_SALES_KEY, WORKSHOP_METADATA_KEY } from './desired';
import type {
  Action,
  Desired,
  LinkChanges,
  Observed,
  ObservedLink,
  ObservedPromo,
} from './model';

const oldestFirst = (a: ObservedLink, b: ObservedLink) =>
  a.created - b.created || a.id.localeCompare(b.id);

function carriedSales(link: ObservedLink): number {
  const carried = Number(link.metadata[CARRIED_SALES_KEY] ?? 0);
  return Number.isInteger(carried) && carried > 0 ? carried : 0;
}

export function sameSet(
  observed: readonly string[] | null,
  want: readonly string[],
): boolean {
  if (observed === null) return false;
  const have = new Set(observed);
  return have.size === want.length && want.every((m) => have.has(m));
}

function linkDrift(desired: Desired, link: ObservedLink): LinkChanges {
  const want = desired.link;
  const changes: Record<string, unknown> = {};
  if (link.limit !== want.limit - carriedSales(link)) {
    changes.limit = want.limit - carriedSales(link);
  }
  if (link.redirectUrl !== want.redirectUrl) {
    changes.redirectUrl = want.redirectUrl;
  }
  if (link.inactiveMessage !== want.inactiveMessage) {
    changes.inactiveMessage = want.inactiveMessage;
  }
  if (link.allowPromotionCodes !== want.allowPromotionCodes) {
    changes.allowPromotionCodes = want.allowPromotionCodes;
  }
  if (link.automaticTax) changes.automaticTax = false;
  if (!sameSet(link.paymentMethodTypes, want.paymentMethodTypes)) {
    changes.paymentMethodTypes = want.paymentMethodTypes;
  }
  if (link.quantity !== 1 || link.adjustableQuantityEnabled) {
    changes.fixLineItem = link.lineItemId;
  }
  return changes;
}

export function plan(desired: Desired, observed: Observed): Action[] {
  const actions: Action[] = [];
  const { product, price, link: want } = desired;

  if (observed.product === undefined) {
    actions.push({ kind: 'createProduct', ...product });
  } else if (
    observed.product.name !== product.name ||
    !observed.product.active
  ) {
    actions.push({
      kind: 'updateProduct',
      id: product.id,
      from: observed.product.name,
      name: product.name,
      ...(observed.product.active ? {} : { reactivate: true as const }),
    });
  }

  const kept = observed.activePrices.find(
    (p) =>
      p.amount === price.amount &&
      p.currency === price.currency &&
      p.lookupKey === price.lookupKey,
  );
  if (kept === undefined) {
    actions.push({
      kind: 'createPrice',
      productId: product.id,
      amount: price.amount,
      currency: price.currency,
      lookupKey: price.lookupKey,
      transferLookupKey: observed.priceHoldingKey !== undefined,
    });
  }

  const early = desired.earlyBird;
  const staleCoupon =
    early !== undefined &&
    observed.coupon !== undefined &&
    (observed.coupon.amountOff !== early.amountOff ||
      observed.coupon.currency !== early.currency ||
      observed.coupon.redeemBy !== early.redeemBy);
  const onStaleCoupon = (p: ObservedPromo) =>
    staleCoupon && p.couponId === early.couponId;
  if (early !== undefined) {
    if (staleCoupon) {
      for (const promo of observed.promos.filter(onStaleCoupon)) {
        actions.push({ kind: 'deactivatePromo', promo });
      }
      actions.push({ kind: 'deleteCoupon', id: early.couponId });
    }
    if (observed.coupon === undefined || staleCoupon) {
      actions.push({
        kind: 'createCoupon',
        id: early.couponId,
        amountOff: early.amountOff,
        currency: early.currency,
        redeemBy: early.redeemBy,
      });
    }
  }
  const matchingPromo =
    early === undefined || staleCoupon
      ? undefined
      : observed.promos.find(
          (p) =>
            p.code.toLowerCase() === early.code.toLowerCase() &&
            p.couponId === early.couponId &&
            p.expiresAt === early.expiresAt,
        );
  for (const promo of observed.promos) {
    if (promo !== matchingPromo && !onStaleCoupon(promo)) {
      actions.push({ kind: 'deactivatePromo', promo });
    }
  }
  if (early !== undefined && matchingPromo === undefined) {
    actions.push({
      kind: 'createPromo',
      code: early.code,
      couponId: early.couponId,
      expiresAt: early.expiresAt,
      workshop: price.lookupKey,
    });
  }

  const ours = observed.links.filter(
    (l) => l.metadata[WORKSHOP_METADATA_KEY] === price.lookupKey,
  );
  // Stripe cannot change consent_collection on a link, so a link with the
  // wrong waiver setting is replaced the way a link on an old price is.
  const current =
    kept === undefined
      ? []
      : ours.filter(
          (l) =>
            l.priceId === kept.id && l.termsRequired === want.termsRequired,
        );
  const superseded = ours.filter((l) => !current.includes(l));
  const activeCurrent = current.filter((l) => l.active).sort(oldestFirst);
  const [primary, ...extras] = activeCurrent;
  const hasPlacesLeft = (l: ObservedLink) =>
    l.limit === null || l.count < l.limit;
  const [switchedOff] = current
    .filter((l) => !l.active && hasPlacesLeft(l))
    .sort(oldestFirst);

  for (const link of superseded.filter((l) => l.active)) {
    actions.push({ kind: 'deactivateLink', link });
  }
  if (primary !== undefined) {
    const changes = linkDrift(desired, primary);
    if (Object.keys(changes).length > 0) {
      actions.push({ kind: 'updateLink', id: primary.id, changes });
    }
  } else if (switchedOff !== undefined) {
    actions.push({
      kind: 'updateLink',
      id: switchedOff.id,
      changes: { ...linkDrift(desired, switchedOff), active: true },
    });
  } else if (current.length === 0) {
    const carried = superseded.reduce((sum, l) => sum + l.count, 0);
    const limit = want.limit - carried;
    if (limit >= 1) {
      actions.push({
        kind: 'createLink',
        priceId: kept?.id ?? null,
        limit,
        carried,
        settings: {
          redirectUrl: want.redirectUrl,
          inactiveMessage: want.inactiveMessage,
          allowPromotionCodes: want.allowPromotionCodes,
          automaticTax: want.automaticTax,
          termsRequired: want.termsRequired,
          paymentMethodTypes: want.paymentMethodTypes,
          metadata:
            carried > 0
              ? { ...want.metadata, [CARRIED_SALES_KEY]: String(carried) }
              : want.metadata,
        },
      });
    }
  }
  for (const link of extras) {
    actions.push({ kind: 'deactivateLink', link });
  }

  for (const stale of observed.activePrices) {
    if (stale !== kept) actions.push({ kind: 'deactivatePrice', price: stale });
  }
  return actions;
}
