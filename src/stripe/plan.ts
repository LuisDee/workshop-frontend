import {
  EARLY_ENDED_KEY,
  EARLY_SETTLED_KEY,
  tierLookupKey,
  tierOfLink,
  WORKSHOP_METADATA_KEY,
} from './desired';
import {
  TIERS,
  type Action,
  type CustomField,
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

function sameRecord(
  a: Readonly<Record<string, string>>,
  b: Readonly<Record<string, string>>,
): boolean {
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length && keys.every((k) => a[k] === b[k])
  );
}

export function sameFields(
  a: readonly CustomField[],
  b: readonly CustomField[],
): boolean {
  return (
    a.length === b.length &&
    a.every((f, i) => {
      const o = b[i];
      return (
        o?.key !== undefined &&
        f.key === o.key &&
        f.label === o.label &&
        f.type === o.type &&
        f.optional === o.optional
      );
    })
  );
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
  if (!link.nameRequired) changes.nameRequired = want.nameRequired;
  if (link.customerCreation !== want.customerCreation) {
    changes.customerCreation = want.customerCreation;
  }
  if (!sameRecord(link.paymentMetadata, want.paymentMetadata)) {
    changes.paymentMetadata = want.paymentMetadata;
  }
  if (!sameFields(link.customFields, want.customFields)) {
    changes.customFields = want.customFields;
  }
  if (link.quantity !== 1 || link.adjustableQuantityEnabled) {
    changes.fixLineItem = link.lineItemId;
  }
  return changes;
}

function shares(wanted: ReadonlySet<Tier>, left: number): Record<Tier, number> {
  if (!wanted.has('early')) return { early: 0, standard: left };
  const standard = left >= 2 ? 1 : 0;
  return { early: left - standard, standard };
}

function open(link: ObservedLink, capacity: number): number {
  if (!link.active) return 0;
  return Math.max(0, (link.limit ?? capacity + link.count) - link.count);
}

function openChange(
  action: Action,
  byId: ReadonlyMap<string, ObservedLink>,
  capacity: number,
): number {
  switch (action.kind) {
    case 'deactivateLink':
      return -open(action.link, capacity);
    case 'updateLink': {
      const link = byId.get(action.id);
      if (link === undefined) return 0;
      const after =
        (action.changes.active ?? link.active)
          ? Math.max(
              0,
              (action.changes.limit ?? link.limit ?? capacity + link.count) -
                link.count,
            )
          : 0;
      return after - open(link, capacity);
    }
    default:
      return 0;
  }
}

function lowerFirst(
  actions: readonly Action[],
  observed: readonly ObservedLink[],
  capacity: number,
): Action[] {
  const byId = new Map(observed.map((l) => [l.id, l]));
  const changes = actions.map((action) => ({
    action,
    delta: openChange(action, byId, capacity),
  }));
  return [
    ...changes.filter((c) => c.delta < 0),
    ...changes.filter((c) => c.delta >= 0),
  ].map((c) => c.action);
}

/** The steps up to and including the last one that closes or lowers a link. */
export function closingSteps(
  actions: readonly Action[],
  observed: Observed,
  capacity: number,
): Action[] {
  const byId = new Map(observed.links.map((l) => [l.id, l]));
  let last = -1;
  actions.forEach((action, i) => {
    if (openChange(action, byId, capacity) < 0) last = i;
  });
  return actions.slice(0, last + 1);
}

export function plan(desired: Desired, observed: Observed): Action[] {
  const actions: Action[] = [];
  const { product, capacity } = desired;

  const stamp =
    desired.generation === undefined ? {} : { generation: desired.generation };
  if (observed.product === undefined) {
    actions.push({ kind: 'createProduct', ...product, ...stamp });
  } else if (
    observed.product.name !== product.name ||
    !observed.product.active ||
    (desired.generation !== undefined &&
      observed.product.generation !== desired.generation)
  ) {
    actions.push({
      kind: 'updateProduct',
      id: product.id,
      from: observed.product.name,
      name: product.name,
      ...(observed.product.active ? {} : { reactivate: true as const }),
      ...stamp,
      ...(observed.product.generation === undefined
        ? {}
        : { fromGeneration: observed.product.generation }),
    });
  }

  const ours = observed.links.filter(
    (l) => l.metadata[WORKSHOP_METADATA_KEY] === desired.workshop,
  );
  const isRetired = (l: ObservedLink) =>
    desired.earlyEnds !== undefined &&
    tierOfLink(l) === 'early' &&
    l.metadata[EARLY_ENDED_KEY] === desired.earlyEnds;
  const tiers = ours.some(isRetired)
    ? desired.tiers.filter((t) => t.tier !== 'early')
    : desired.tiers;
  const wanted = new Set(tiers.map((t) => t.tier));
  const kept = new Map<Tier, string>();
  for (const spec of tiers) {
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

  const sold = ours.reduce((sum, l) => sum + l.count, 0);
  const share = shares(wanted, Math.max(0, capacity - sold));

  const linkActions: Action[] = [];
  const afterRaises: Action[] = [];
  for (const tier of TIERS) {
    const spec = tiers.find((t) => t.tier === tier);
    const mine = ours.filter((l) => tierOfLink(l) === tier);
    if (spec === undefined && tier === 'early' && desired.earlyEnds) {
      const retire = desired.earlyEnds;
      for (const link of mine) {
        if (link.active) {
          linkActions.push({ kind: 'deactivateLink', link, retire });
        } else if (link.metadata[EARLY_ENDED_KEY] !== retire) {
          linkActions.push({
            kind: 'updateLink',
            id: link.id,
            changes: { metadata: { [EARLY_ENDED_KEY]: retire } },
          });
        }
        if (
          !link.active &&
          link.metadata[EARLY_ENDED_KEY] === retire &&
          link.metadata[EARLY_SETTLED_KEY] !== retire
        ) {
          afterRaises.push({
            kind: 'updateLink',
            id: link.id,
            changes: { metadata: { [EARLY_SETTLED_KEY]: retire } },
          });
        }
      }
      continue;
    }
    if (spec === undefined || share[tier] === 0) {
      for (const link of mine.filter((l) => l.active)) {
        linkActions.push({ kind: 'deactivateLink', link });
      }
      continue;
    }
    const priceId = kept.get(tier);
    const current = mine.filter(
      (l) =>
        l.priceId === priceId && l.termsRequired === spec.link.termsRequired,
    );
    const superseded = mine.filter((l) => !current.includes(l));
    const [primary, ...extras] = current
      .filter((l) => l.active)
      .sort(oldestFirst);
    // With no active link in `current`, every link in it is switched off.
    const [switchedOff] = [...current].sort(oldestFirst);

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
    } else {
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
  actions.push(...lowerFirst(linkActions, ours, capacity), ...afterRaises);

  const keptIds = new Set(kept.values());
  for (const stale of observed.activePrices) {
    if (!keptIds.has(stale.id)) {
      actions.push({ kind: 'deactivatePrice', price: stale });
    }
  }
  return actions;
}

/**
 * What the clock alone causes: closing a link, moving places between the
 * links, and retiring the early price. Anything that follows from a different
 * workshop file is dropped, because a Worker holding a different file is
 * fenced before it plans. An update that mixes both keeps only its clock part,
 * so a Dashboard edit to one field never strands the places move beside it.
 */
export function clockOnly(
  desired: Desired,
): (action: Action) => Action | undefined {
  const earlyKey = tierLookupKey(desired.workshop, 'early');
  return (action) => {
    switch (action.kind) {
      case 'deactivateLink':
        return action;
      case 'updateLink': {
        const { limit, active, metadata } = action.changes;
        const early = Object.fromEntries(
          Object.entries(metadata ?? {}).filter(([k]) =>
            k.startsWith('early_'),
          ),
        );
        const changes: LinkChanges = {
          ...(limit === undefined ? {} : { limit }),
          ...(active === undefined ? {} : { active }),
          ...(Object.keys(early).length === 0 ? {} : { metadata: early }),
        };
        return Object.keys(changes).length === 0
          ? undefined
          : { ...action, changes };
      }
      case 'deactivatePrice':
        return action.price.lookupKey === earlyKey ? action : undefined;
      default:
        return undefined;
    }
  };
}
