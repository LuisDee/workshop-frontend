import { CARRIED_SALES_KEY, WORKSHOP_METADATA_KEY } from './desired';
import type {
  Action,
  Desired,
  LinkChanges,
  Observed,
  ObservedLink,
} from './model';

const oldestFirst = (a: ObservedLink, b: ObservedLink) =>
  a.created - b.created || a.id.localeCompare(b.id);

function carriedSales(link: ObservedLink): number {
  const carried = Number(link.metadata[CARRIED_SALES_KEY] ?? 0);
  return Number.isInteger(carried) && carried > 0 ? carried : 0;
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
  } else if (observed.product.name !== product.name) {
    actions.push({
      kind: 'updateProduct',
      id: product.id,
      from: observed.product.name,
      name: product.name,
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
  if (early !== undefined) {
    if (observed.coupon === undefined) {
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
    early === undefined
      ? undefined
      : observed.promos.find(
          (p) =>
            p.code.toLowerCase() === early.code.toLowerCase() &&
            p.couponId === early.couponId &&
            p.expiresAt === early.expiresAt,
        );
  for (const promo of observed.promos) {
    if (promo !== matchingPromo)
      actions.push({ kind: 'deactivatePromo', promo });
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
  const current =
    kept === undefined ? [] : ours.filter((l) => l.priceId === kept.id);
  const superseded = ours.filter((l) => !current.includes(l));
  const activeCurrent = current.filter((l) => l.active).sort(oldestFirst);
  const [primary, ...extras] = activeCurrent;

  for (const link of superseded.filter((l) => l.active)) {
    actions.push({ kind: 'deactivateLink', link });
  }
  if (primary !== undefined) {
    const changes = linkDrift(desired, primary);
    if (Object.keys(changes).length > 0) {
      actions.push({ kind: 'updateLink', id: primary.id, changes });
    }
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
