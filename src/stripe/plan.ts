import { tierLookupKey, tierOfLink, WORKSHOP_METADATA_KEY } from './desired';
import {
  TIERS,
  type Action,
  type Desired,
  type LinkChanges,
  type Observed,
  type ObservedLink,
  type Tier,
  type TierSpec,
} from './model';

const oldestFirst = (a: ObservedLink, b: ObservedLink) =>
  a.created - b.created || a.id.localeCompare(b.id);

export function sameSet(
  observed: readonly string[] | null,
  want: readonly string[],
): boolean {
  if (observed === null) return false;
  const have = new Set(observed);
  return have.size === want.length && want.every((m) => have.has(m));
}

function linkDrift(
  spec: TierSpec,
  link: ObservedLink,
  limit: number,
): LinkChanges {
  const want = spec.link;
  const changes: Record<string, unknown> = {};
  if (link.limit !== limit) changes.limit = limit;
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

/**
 * Stripe counts sales per link, so one pool of places is shared out as limits.
 * Every active link may sell its own count plus its share, and the shares add
 * up to what is left. Before the cut-off the standard link keeps one place only
 * while two or more are left, so the last place is sold at the early price the
 * page promises.
 */
function shares(wanted: ReadonlySet<Tier>, left: number): Record<Tier, number> {
  if (!wanted.has('early')) return { early: 0, standard: left };
  const standard = left >= 2 ? 1 : 0;
  return { early: left - standard, standard };
}

/** Places a link can still sell, as Stripe will enforce them. */
function open(link: ObservedLink, capacity: number): number {
  if (!link.active) return 0;
  return Math.max(0, (link.limit ?? capacity + link.count) - link.count);
}

/**
 * Lowering a limit is safe at any moment and raising one is not, so a run that
 * stops after any single write never has more places open than are left.
 */
function lowerFirst(
  actions: readonly Action[],
  observed: readonly ObservedLink[],
  capacity: number,
): Action[] {
  const byId = new Map(observed.map((l) => [l.id, l]));
  const change = (action: Action): number => {
    switch (action.kind) {
      case 'createLink':
        return action.limit;
      case 'deactivateLink':
        return -open(action.link, capacity);
      case 'updateLink': {
        const link = byId.get(action.id);
        if (link === undefined) return 0;
        const after =
          (action.changes.active ?? link.active)
            ? Math.max(
                0,
                (action.changes.limit ?? link.limit ?? 0) - link.count,
              )
            : 0;
        return after - open(link, capacity);
      }
      default:
        return 0;
    }
  };
  const changes = actions.map((action) => ({ action, delta: change(action) }));
  return [
    ...changes.filter((c) => c.delta < 0),
    ...changes.filter((c) => c.delta >= 0),
  ].map((c) => c.action);
}

export function plan(desired: Desired, observed: Observed): Action[] {
  const actions: Action[] = [];
  const { product, capacity } = desired;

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

  const wanted = new Set(desired.tiers.map((t) => t.tier));
  const kept = new Map<Tier, string>();
  for (const spec of desired.tiers) {
    const { amount, currency, lookupKey } = spec.price;
    const found = observed.activePrices.find(
      (p) =>
        p.amount === amount &&
        p.currency === currency &&
        p.lookupKey === lookupKey,
    );
    if (found !== undefined) {
      kept.set(spec.tier, found.id);
      continue;
    }
    actions.push({
      kind: 'createPrice',
      productId: product.id,
      amount,
      currency,
      lookupKey,
      transferLookupKey: observed.keyHolders.some(
        (p) => p.lookupKey === lookupKey,
      ),
    });
  }

  for (const promo of observed.promos) {
    actions.push({ kind: 'deactivatePromo', promo });
  }

  const ours = observed.links.filter(
    (l) => l.metadata[WORKSHOP_METADATA_KEY] === desired.workshop,
  );
  const sold = ours.reduce((sum, l) => sum + l.count, 0);
  const share = shares(wanted, Math.max(0, capacity - sold));

  const linkActions: Action[] = [];
  for (const tier of TIERS) {
    const spec = desired.tiers.find((t) => t.tier === tier);
    const mine = ours.filter((l) => tierOfLink(l) === tier);
    if (spec === undefined || share[tier] === 0) {
      for (const link of mine.filter((l) => l.active)) {
        linkActions.push({ kind: 'deactivateLink', link });
      }
      continue;
    }
    const priceId = kept.get(tier);
    // Stripe cannot change consent_collection on a link, so a link with the
    // wrong waiver setting is replaced the way a link on an old price is.
    const current =
      priceId === undefined
        ? []
        : mine.filter(
            (l) =>
              l.priceId === priceId &&
              l.termsRequired === spec.link.termsRequired,
          );
    const superseded = mine.filter((l) => !current.includes(l));
    const [primary, ...extras] = current
      .filter((l) => l.active)
      .sort(oldestFirst);
    const [switchedOff] = current.filter((l) => !l.active).sort(oldestFirst);

    for (const link of superseded.filter((l) => l.active)) {
      linkActions.push({ kind: 'deactivateLink', link });
    }
    const limitFor = (link: ObservedLink) => link.count + share[tier];
    if (primary !== undefined) {
      const changes = linkDrift(spec, primary, limitFor(primary));
      if (Object.keys(changes).length > 0) {
        linkActions.push({ kind: 'updateLink', id: primary.id, changes });
      }
    } else if (switchedOff !== undefined) {
      linkActions.push({
        kind: 'updateLink',
        id: switchedOff.id,
        changes: {
          ...linkDrift(spec, switchedOff, limitFor(switchedOff)),
          active: true,
        },
      });
    } else if (current.length === 0) {
      linkActions.push({
        kind: 'createLink',
        tier,
        priceId: priceId ?? null,
        priceLookupKey: tierLookupKey(desired.workshop, tier),
        limit: share[tier],
        settings: spec.link,
      });
    }
    for (const link of extras) {
      linkActions.push({ kind: 'deactivateLink', link });
    }
  }
  actions.push(...lowerFirst(linkActions, ours, capacity));

  const keptIds = new Set(kept.values());
  for (const stale of observed.activePrices) {
    if (!keptIds.has(stale.id)) {
      actions.push({ kind: 'deactivatePrice', price: stale });
    }
  }
  return actions;
}
