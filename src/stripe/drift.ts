import type {
  Action,
  Desired,
  Drift,
  Observed,
  ObservedCoupon,
  ObservedLink,
  ObservedPrice,
  ObservedPromo,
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
  action: Extract<Action, { kind: 'createCoupon' }>,
  coupon: ObservedCoupon | undefined,
): Drift[] {
  const object = `coupon ${action.id}`;
  if (coupon === undefined) return [drift(object, 'exists', 'yes', 'missing')];
  const lines: Drift[] = [];
  if (coupon.amountOff !== action.amountOff) {
    lines.push(drift(object, 'amount_off', action.amountOff, coupon.amountOff));
  }
  if (coupon.currency !== action.currency) {
    lines.push(drift(object, 'currency', action.currency, coupon.currency));
  }
  if (coupon.redeemBy !== action.redeemBy) {
    lines.push(drift(object, 'redeem_by', action.redeemBy, coupon.redeemBy));
  }
  return lines;
}

function promoDrift(
  promo: ObservedPromo,
  desired: Desired,
  couponRebuilt: boolean,
): Drift[] {
  const object = `promo_code ${promo.code}`;
  const early = desired.earlyBird;
  const wanted = early?.code.toLowerCase() === promo.code.toLowerCase();
  if (early === undefined || !wanted) {
    return [drift(object, 'active', false, true)];
  }
  if (promo.couponId !== early.couponId) {
    return [drift(object, 'coupon', early.couponId, promo.couponId)];
  }
  if (promo.expiresAt !== early.expiresAt) {
    return [drift(object, 'expires_at', early.expiresAt, promo.expiresAt)];
  }
  if (couponRebuilt) return [];
  return [drift(object, 'active', false, true)];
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
  const candidate =
    observed.activePrices.find(
      (p) => p.lookupKey === desired.price.lookupKey,
    ) ??
    observed.activePrices[0] ??
    observed.priceHoldingKey;
  const replacingForTerms = actions.some(
    (a) =>
      a.kind === 'deactivateLink' &&
      a.link.termsRequired !== desired.link.termsRequired,
  );
  const couponRebuilt = actions.some((a) => a.kind === 'deleteCoupon');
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
        break;
      case 'createPrice':
        lines.push(...priceDrift(action, candidate));
        break;
      case 'deactivatePrice':
        if (action.price.id !== candidate?.id) {
          lines.push(drift(`price ${action.price.id}`, 'active', false, true));
        }
        break;
      case 'createCoupon':
        lines.push(...couponDrift(action, observed.coupon));
        break;
      case 'deleteCoupon':
        break;
      case 'deactivatePromo':
        lines.push(...promoDrift(action.promo, desired, couponRebuilt));
        break;
      case 'createPromo':
        if (
          !observed.promos.some(
            (p) => p.code.toLowerCase() === action.code.toLowerCase(),
          )
        ) {
          lines.push(
            drift(`promo_code ${action.code}`, 'active', true, 'none active'),
          );
        }
        break;
      case 'createLink':
        if (replacingForTerms) break;
        lines.push(
          drift(`link ${desired.price.lookupKey}`, 'exists', 'yes', 'missing'),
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
      case 'deactivateLink':
        if (action.link.termsRequired !== desired.link.termsRequired) {
          lines.push(
            drift(
              `link ${action.link.id}`,
              'consent_collection.terms_of_service (link will be replaced)',
              desired.link.termsRequired ? 'required' : 'none',
              action.link.termsRequired ? 'required' : 'none',
            ),
          );
        } else {
          lines.push(drift(`link ${action.link.id}`, 'active', false, true));
        }
        break;
    }
  }
  if (actions.length > 0 && lines.length === 0) {
    lines.push(
      drift(
        `workshop ${desired.price.lookupKey}`,
        'plan',
        'no changes',
        actions.length,
      ),
    );
  }
  return lines;
}
