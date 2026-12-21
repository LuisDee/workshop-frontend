import { LINK_AT_CHECKOUT } from './desired';
import type { Drift } from './model';

/**
 * Stripe's Link quick-pay at Checkout is an account setting on the default
 * payment method configuration, not a field of a Payment Link or a workshop.
 * `others` is every other method's display preference at read time, so a
 * write can be checked for touching anything but Link.
 */
export type LinkAtCheckout =
  | {
      readonly kind: 'present';
      readonly configId: string;
      readonly value: 'on' | 'off';
      readonly others: Readonly<Record<string, string>>;
    }
  | { readonly kind: 'none' };

export interface LinkSwitch {
  readonly kind: 'switchLinkOff';
  readonly configId: string;
}

export function planLinkSetting(state: LinkAtCheckout): LinkSwitch | undefined {
  if (state.kind === 'none' || state.value === LINK_AT_CHECKOUT) {
    return undefined;
  }
  return { kind: 'switchLinkOff', configId: state.configId };
}

export function linkDrift(switchOff: LinkSwitch): Drift {
  return {
    object: `payment_method_configuration ${switchOff.configId}`,
    field: 'link.display_preference',
    file: 'off',
    stripe: 'on',
  };
}

export function renderLinkSwitch(switchOff: LinkSwitch): string {
  return `~ payment method configuration ${switchOff.configId} link.display_preference on -> off`;
}

export const LINK_NOT_CHECKED =
  'link setting NOT checked: the key cannot read payment method configurations. Give it payment_method_configurations_read and payment_method_configurations_write.';
