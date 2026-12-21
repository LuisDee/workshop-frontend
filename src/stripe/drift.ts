import { roleOfLink, tierLookupKey, tierOf } from './desired';
import {
  TIERS,
  type Action,
  type CustomField,
  type Desired,
  type Drift,
  type Observed,
  type ObservedLink,
  type ObservedPrice,
  type Tier,
} from './model';

type Shown = string | number | boolean | null;

const show = (value: Shown): string =>
  value === null ? 'none' : String(value);

const drift = (
  object: string,
  field: string,
  file: Shown,
  stripe: Shown,
): Drift => ({ object, field, file: show(file), stripe: show(stripe) });

const showPairs = (pairs: Readonly<Record<string, string>>): string =>
  Object.keys(pairs).length === 0
    ? 'none'
    : Object.entries(pairs)
        .map(([k, v]) => `${k}=${v}`)
        .join(',');

const showFields = (fields: readonly CustomField[]): string =>
  fields.length === 0
    ? 'none'
    : fields
        .map(
          (f) =>
            `${f.key}:${f.type}:${f.optional ? 'optional' : 'required'}:"${f.label}"`,
        )
        .join(',');

function priceDrift(
  action: Extract<Action, { kind: 'createPrice' }>,
  candidate: ObservedPrice | undefined,
): Drift[] {
  if (candidate === undefined) {
    return [drift(`price ${action.lookupKey}`, 'exists', 'yes', 'missing')];
  }
  const object = `price ${candidate.id}`;
  const lines: Drift[] = [];
  if (candidate.amount !== action.amount) {
    lines.push(drift(object, 'amount', action.amount, candidate.amount));
  }
  if (candidate.currency !== action.currency) {
    lines.push(drift(object, 'currency', action.currency, candidate.currency));
  }
  if (candidate.lookupKey !== action.lookupKey) {
    lines.push(
      drift(object, 'lookup_key', action.lookupKey, candidate.lookupKey),
    );
  }
  if (!candidate.active) lines.push(drift(object, 'active', true, false));
  return lines;
}

function couponDrift(
  action: Extract<Action, { kind: 'deleteCoupon' }>,
  desired: Desired,
): Drift[] {
  const { coupon } = action;
  const object = `coupon ${coupon.id}`;
  const lines: Drift[] = [];
  if (coupon.percentOff !== 100) {
    lines.push(drift(object, 'percent_off', 100, coupon.percentOff));
  }
  if (
    coupon.appliesToProducts.length !== 1 ||
    coupon.appliesToProducts[0] !== desired.product.id
  ) {
    lines.push(
      drift(
        object,
        'applies_to.products',
        desired.product.id,
        coupon.appliesToProducts.join(',') || 'every product',
      ),
    );
  }
  if (coupon.maxRedemptions !== desired.testBooking.limit) {
    lines.push(
      drift(
        object,
        'max_redemptions',
        desired.testBooking.limit,
        coupon.maxRedemptions,
      ),
    );
  }
  if (!coupon.managed)
    lines.push(drift(object, 'managed_by', 'workshop-sync', 'none'));
  if (coupon.workshop !== desired.workshop) {
    lines.push(
      drift(object, 'metadata.workshop', desired.workshop, coupon.workshop),
    );
  }
  return lines;
}

function linkChangeDrift(
  action: Extract<Action, { kind: 'updateLink' }>,
  link: ObservedLink | undefined,
): Drift[] {
  const object = `link ${action.id}`;
  if (link === undefined) return [drift(object, 'exists', 'yes', 'missing')];
  const { changes } = action;
  const lines: Drift[] = [];
  if (changes.active !== undefined) {
    lines.push(drift(object, 'active', changes.active, link.active));
  }
  if (changes.limit !== undefined) {
    lines.push(drift(object, 'limit', changes.limit, link.limit));
  }
  if (changes.redirectUrl !== undefined) {
    lines.push(
      drift(object, 'success_url', changes.redirectUrl, link.redirectUrl),
    );
  }
  if (changes.inactiveMessage !== undefined) {
    lines.push(
      drift(
        object,
        'inactive_message',
        changes.inactiveMessage,
        link.inactiveMessage,
      ),
    );
  }
  if (changes.allowPromotionCodes !== undefined) {
    lines.push(
      drift(
        object,
        'allow_promotion_codes',
        changes.allowPromotionCodes,
        link.allowPromotionCodes,
      ),
    );
  }
  if (changes.automaticTax !== undefined) {
    lines.push(
      drift(object, 'automatic_tax', changes.automaticTax, link.automaticTax),
    );
  }
  if (changes.paymentMethodTypes !== undefined) {
    lines.push(
      drift(
        object,
        'payment_method_types',
        changes.paymentMethodTypes.join(','),
        link.paymentMethodTypes === null
          ? 'account default'
          : [...link.paymentMethodTypes].sort().join(','),
      ),
    );
  }
  if (changes.nameRequired !== undefined) {
    lines.push(
      drift(
        object,
        'name_collection.individual',
        'required',
        link.nameRequired ? 'required' : 'not required',
      ),
    );
  }
  if (changes.customerCreation !== undefined) {
    lines.push(
      drift(
        object,
        'customer_creation',
        changes.customerCreation,
        link.customerCreation,
      ),
    );
  }
  if (changes.paymentMetadata !== undefined) {
    lines.push(
      drift(
        object,
        'payment_intent_data.metadata',
        showPairs(changes.paymentMetadata),
        showPairs(link.paymentMetadata),
      ),
    );
  }
  if (changes.customFields !== undefined) {
    lines.push(
      drift(
        object,
        'custom_fields',
        showFields(changes.customFields),
        showFields(link.customFields),
      ),
    );
  }
  if (changes.fixLineItem !== undefined) {
    if (link.quantity !== 1) {
      lines.push(drift(object, 'quantity', 1, link.quantity));
    }
    if (link.adjustableQuantityEnabled) {
      lines.push(drift(object, 'adjustable_quantity', false, true));
    }
  }
  return lines;
}

export function driftOf(
  actions: readonly Action[],
  observed: Observed,
  desired: Desired,
): Drift[] {
  const tierKeys = new Set(
    TIERS.map((tier) => tierLookupKey(desired.workshop, tier)),
  );
  const candidateFor = (lookupKey: string): ObservedPrice | undefined =>
    observed.activePrices.find((p) => p.lookupKey === lookupKey) ??
    observed.activePrices.find(
      (p) => p.lookupKey === null || !tierKeys.has(p.lookupKey),
    ) ??
    observed.keyHolders.find((p) => p.lookupKey === lookupKey);
  const described = new Set(
    actions.flatMap((a) =>
      a.kind === 'createPrice' ? [candidateFor(a.lookupKey)?.id] : [],
    ),
  );
  const replacingForTerms = (tier: Tier) =>
    actions.some(
      (a) =>
        a.kind === 'deactivateLink' &&
        roleOfLink(a.link) === tier &&
        a.link.termsRequired !== tierOf(desired, tier)?.link.termsRequired,
    );
  const lines: Drift[] = [];
  for (const action of actions) {
    switch (action.kind) {
      case 'createProduct':
        lines.push(drift(`product ${action.id}`, 'exists', 'yes', 'missing'));
        break;
      case 'updateProduct':
        if (action.from !== action.name) {
          lines.push(
            drift(`product ${action.id}`, 'name', action.name, action.from),
          );
        }
        if (action.reactivate === true) {
          lines.push(drift(`product ${action.id}`, 'active', true, false));
        }
        if (
          action.generation !== undefined &&
          action.generation !== action.fromGeneration
        ) {
          lines.push(
            drift(
              `product ${action.id}`,
              'generation (account not synced from this file)',
              action.generation,
              action.fromGeneration ?? null,
            ),
          );
        }
        break;
      case 'createPrice':
        lines.push(...priceDrift(action, candidateFor(action.lookupKey)));
        break;
      case 'deactivatePrice':
        if (!described.has(action.price.id)) {
          lines.push(drift(`price ${action.price.id}`, 'active', false, true));
        }
        break;
      case 'setPromoActive':
        lines.push(
          drift(
            `promo_code ${action.promo.id}`,
            'active',
            action.active,
            action.promo.active,
          ),
        );
        if (
          action.promo.couponId === desired.testBooking.couponId &&
          action.promo.workshop !== desired.workshop
        ) {
          lines.push(
            drift(
              `promo_code ${action.promo.id}`,
              'metadata.workshop',
              desired.workshop,
              action.promo.workshop,
            ),
          );
        }
        break;
      case 'createCoupon':
        if (!actions.some((a) => a.kind === 'deleteCoupon')) {
          lines.push(drift(`coupon ${action.id}`, 'exists', 'yes', 'missing'));
        }
        break;
      case 'deleteCoupon':
        lines.push(...couponDrift(action, desired));
        break;
      case 'createPromo':
        if (!actions.some((a) => a.kind === 'deleteCoupon')) {
          lines.push(
            drift(
              `promo_code of coupon ${action.couponId}`,
              'exists',
              'yes',
              'missing',
            ),
          );
        }
        break;
      case 'createTestLink':
        lines.push(
          drift(
            `link test ${action.priceLookupKey}`,
            'exists',
            'yes',
            'missing',
          ),
        );
        break;
      case 'createLink':
        if (replacingForTerms(action.tier)) break;
        lines.push(
          drift(`link ${action.priceLookupKey}`, 'exists', 'yes', 'missing'),
        );
        break;
      case 'updateLink':
        lines.push(
          ...linkChangeDrift(
            action,
            observed.links.find((l) => l.id === action.id),
          ),
        );
        break;
      case 'deactivateLink': {
        const role = roleOfLink(action.link);
        const want = role === 'test' ? undefined : tierOf(desired, role);
        if (
          want !== undefined &&
          action.link.termsRequired !== want.link.termsRequired
        ) {
          lines.push(
            drift(
              `link ${action.link.id}`,
              'consent_collection.terms_of_service (link will be replaced)',
              want.link.termsRequired ? 'required' : 'none',
              action.link.termsRequired ? 'required' : 'none',
            ),
          );
        } else {
          lines.push(drift(`link ${action.link.id}`, 'active', false, true));
        }
        break;
      }
    }
  }
  if (actions.length > 0 && lines.length === 0) {
    lines.push(
      drift(
        `workshop ${desired.workshop}`,
        'plan',
        'no changes',
        actions.length,
      ),
    );
  }
  return lines;
}
