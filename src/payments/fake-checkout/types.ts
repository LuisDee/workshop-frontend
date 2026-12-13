import type { FakeStripe } from '../../stripe/fake';
import type { Desired } from '../../stripe/model';

export const CHECKOUT_PATHS = ['success', 'decline', 'expired'] as const;
export type CheckoutPath = (typeof CHECKOUT_PATHS)[number];

export type Tier = 'early' | 'standard';

export interface Price {
  readonly amount: number;
  readonly currency: string;
  readonly tier: Tier;
}

export type Session =
  | { readonly id: string; readonly state: 'open' }
  | { readonly id: string; readonly state: 'paid' }
  | { readonly id: string; readonly state: 'expired' };

export interface Charge extends Price {
  readonly sessionId: string;
}

export interface World {
  readonly stripe: FakeStripe;
  readonly linkId: string;
  readonly desired: Desired;
  nowOverride: number | null;
  readonly sessions: Map<string, Session>;
  readonly charges: Charge[];
  serial: number;
}

export type Screen =
  | ({ readonly kind: 'pay'; readonly sessionId: string } & Offer)
  | ({ readonly kind: 'declined'; readonly sessionId: string } & Offer)
  | { readonly kind: 'soldOut'; readonly message: string }
  | { readonly kind: 'expired' }
  | { readonly kind: 'redirect'; readonly url: string };

interface Offer extends Price {
  readonly title: string;
}
