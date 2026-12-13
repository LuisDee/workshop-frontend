export type PortMode = 'offline' | 'real';

export interface Payments {
  describe(): { mode: PortMode };
  checkoutUrl(workshopSlug: string): Promise<string>;
  availabilityUrl(workshopSlug: string): string;
}
