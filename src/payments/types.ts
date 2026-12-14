import type { Tier } from '../stripe/model';

export type PortMode = 'offline' | 'real';

export interface Payments {
  describe(): { mode: PortMode };
  checkoutUrl(workshopSlug: string, tier: Tier): Promise<string>;
  availabilityUrl(workshopSlug: string): string;
}
