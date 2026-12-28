import type { Workshop } from '../lib/content-schema';
import type { Tier } from '../stripe/model';

export type PortMode = 'offline' | 'real';

export type Offer =
  | { tier: 'early'; href: string; standard?: string }
  | { tier: 'standard'; href: string };

export interface Payments {
  offer(workshop: Workshop, now: Date): Promise<Offer>;
  describe(): { mode: PortMode };
  checkoutUrl(workshopSlug: string, tier: Tier): Promise<string>;
  availabilityUrl(workshopSlug: string): string;
}
