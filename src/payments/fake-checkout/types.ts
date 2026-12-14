import type { FakeStripe } from '../../stripe/fake';
import type { Workshop } from '../../lib/content-schema';
import type { Desired, Tier } from '../../stripe/model';

export type { Tier };

export const CHECKOUT_PATHS = ['success', 'decline', 'expired'] as const;
export type CheckoutPath = (typeof CHECKOUT_PATHS)[number];

export interface Price {
  readonly amount: number;
  readonly currency: string;
  readonly tier: Tier;
}

export interface Session {
  readonly id: string;
  readonly linkId: string;
  readonly state: 'open' | 'paid' | 'expired';
}

export interface Charge extends Price {
  readonly sessionId: string;
}

export interface World {
  readonly stripe: FakeStripe;
  readonly workshop: Workshop;
  readonly origin: string;
  desired: Desired;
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
