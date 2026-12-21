import { formatPrice } from '../lib/price';
import { roleOfLink } from './desired';
import { ownsPromo } from './plan';
import type { Action, Desired, Drift, Observed, Tier } from './model';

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
      return `+ product  ${action.id}  "${action.name}"${action.generation === undefined ? '' : `  generation ${action.generation}`}`;
    case 'updateProduct': {
      const parts = [`~ product  ${action.id}`];
      if (action.from !== action.name) {
        parts.push(`name "${action.from}" -> "${action.name}"`);
      }
      if (action.reactivate === true) parts.push('active false -> true');
      if (
        action.generation !== undefined &&
        action.generation !== action.fromGeneration
      ) {
        parts.push(
          `generation ${action.fromGeneration ?? 'none'} -> ${action.generation}`,
        );
      }
      return parts.join('  ');
    }
    case 'createPrice':
      return `+ price  ${money(action.amount, action.currency)}  lookup_key=${action.lookupKey}${action.transferLookupKey ? '  (moves the key from the old price)' : ''}`;
    case 'deactivatePrice':
      return `- price  ${action.price.id}  ${money(action.price.amount ?? 0, action.price.currency)}  deactivate`;
    case 'setPromoActive':
      return `~ promo code  ${action.promo.id}  active=${String(action.active)}`;
    case 'createCoupon':
      return `+ coupon  ${action.id}  100% off, once, product ${action.productId}, max ${String(action.maxRedemptions)} uses`;
    case 'deleteCoupon':
      return `- coupon  ${action.coupon.id}  delete (its terms differ from the workshop file)`;
    case 'createPromo':
      return `+ promo code  for coupon ${action.couponId}  max ${String(action.maxRedemptions)} uses  expires ${new Date(action.expiresAt * 1000).toISOString()}  (Stripe makes the code)`;
    case 'createTestLink':
      return `+ link test  limit=${String(action.limit)}  promotion_codes=allowed  waiver=${action.settings.termsRequired ? 'required' : 'none'}  payment_methods=${action.settings.paymentMethodTypes.join(',')}  name=required  customer=${action.settings.customerCreation}  custom_fields=${action.settings.customFields.map((f) => f.key).join(',')}  redirect=${action.settings.redirectUrl}`;
    case 'createLink':
      return `+ link ${action.tier}  limit=${String(action.limit)}  waiver=${action.settings.termsRequired ? 'required' : 'none'}  payment_methods=${action.settings.paymentMethodTypes.join(',')}  name=required  customer=${action.settings.customerCreation}  payment_label=${Object.entries(
        action.settings.paymentMetadata,
      )
        .map(([k, v]) => `${k}=${v}`)
        .join(
          ',',
        )}  custom_fields=${action.settings.customFields.map((f) => f.key).join(',')}  redirect=${action.settings.redirectUrl}`;
    case 'updateLink':
      return `~ link  ${action.id}  ${describeChanges({ ...action.changes })}`;
    case 'deactivateLink':
      return `- link  ${action.link.id}  deactivate`;
  }
}

export function renderPlan(actions: readonly Action[]): string[] {
  return actions.length === 0 ? ['no changes'] : actions.map(renderAction);
}

export function renderBuyLink(tier: Tier, linkUrl: string | undefined) {
  return linkUrl === undefined
    ? `buy link ${tier}: not created yet`
    : `buy link ${tier}: ${linkUrl}`;
}

export function renderDrift(drift: Drift): string {
  return `${drift.object} ${drift.field} file=${drift.file} stripe=${drift.stripe}`;
}

export function renderTestBooking(
  desired: Pick<Desired, 'testBooking' | 'workshop'>,
  observed: Pick<Observed, 'links' | 'promos'>,
): string[] {
  const leftAlone = observed.promos
    .filter((p) => p.active && !ownsPromo(p, desired.workshop))
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((p) => `left alone: ${p.id}`);
  if (!desired.testBooking.enabled) return ['test booking: off', ...leftAlone];
  const hasCode = observed.promos.some(
    (p) => p.couponId === desired.testBooking.couponId,
  );
  const hasLink = observed.links.some(
    (l) => l.active && roleOfLink(l) === 'test',
  );
  return [
    hasCode
      ? 'test booking: the promotion code exists. Read it in the Stripe Dashboard under Coupons.'
      : 'test booking: no promotion code yet',
    hasLink
      ? 'test booking: the test link is open. Find it in the Stripe Dashboard under Payment Links.'
      : 'test booking: no open test link yet',
    ...leftAlone,
  ];
}
