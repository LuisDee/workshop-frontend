import { formatPrice } from '../lib/price';
import type { Action, Desired, Drift } from './model';
import { buyUrl } from './desired';

const money = (amount: number, currency: string) =>
  `${currency.toUpperCase()} ${formatPrice(amount, currency).replace(/^[^\d]*/, '')}`;

function describeChanges(changes: Record<string, unknown>): string {
  return Object.entries(changes)
    .map(([key, value]) =>
      key === 'fixLineItem'
        ? 'line item quantity=1 adjustable_quantity=off'
        : `${key}=${JSON.stringify(value)}`,
    )
    .join(' ');
}

export function renderAction(action: Action): string {
  switch (action.kind) {
    case 'createProduct':
      return `+ product  ${action.id}  "${action.name}"`;
    case 'updateProduct': {
      const parts = [`~ product  ${action.id}`];
      if (action.from !== action.name) {
        parts.push(`name "${action.from}" -> "${action.name}"`);
      }
      if (action.reactivate === true) parts.push('active false -> true');
      return parts.join('  ');
    }
    case 'createPrice':
      return `+ price  ${money(action.amount, action.currency)}  lookup_key=${action.lookupKey}${action.transferLookupKey ? '  (moves the key from the old price)' : ''}`;
    case 'deactivatePrice':
      return `- price  ${action.price.id}  ${money(action.price.amount ?? 0, action.price.currency)}  deactivate`;
    case 'createCoupon':
      return `+ coupon  ${action.id}  ${money(action.amountOff, action.currency)} off  redeem_by=${String(action.redeemBy)}`;
    case 'deleteCoupon':
      return `- coupon  ${action.id}  delete (terms cannot be edited)`;
    case 'deactivatePromo':
      return `- promo code  ${action.promo.code}  ${action.promo.id}  deactivate`;
    case 'createPromo':
      return `+ promo code  ${action.code}  coupon=${action.couponId}  expires_at=${String(action.expiresAt)}`;
    case 'createLink':
      return `+ link  limit=${String(action.limit)}${action.carried > 0 ? `  (${String(action.carried)} already sold on the old link)` : ''}  waiver=${action.settings.termsRequired ? 'required' : 'none'}  payment_methods=${action.settings.paymentMethodTypes.join(',')}  redirect=${action.settings.redirectUrl}`;
    case 'updateLink':
      return `~ link  ${action.id}  ${describeChanges({ ...action.changes })}`;
    case 'deactivateLink':
      return `- link  ${action.link.id}  deactivate`;
  }
}

export function renderPlan(actions: readonly Action[]): string[] {
  return actions.length === 0 ? ['no changes'] : actions.map(renderAction);
}

export function renderBuyLink(desired: Desired, linkUrl: string | undefined) {
  return linkUrl === undefined
    ? 'buy link: not created yet'
    : `buy link: ${buyUrl(linkUrl, desired.earlyBird?.code)}`;
}

export function renderDrift(drift: Drift): string {
  return `${drift.object} ${drift.field} file=${drift.file} stripe=${drift.stripe}`;
}
