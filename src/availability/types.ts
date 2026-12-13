import type { StripeGateway } from '../stripe/gateway';

export type Places =
  | {
      kind: 'known';
      limit: number;
      count: number;
      left: number;
      soldOut: boolean;
      readAt: string;
    }
  | { kind: 'closed'; readAt: string }
  | { kind: 'unknown' };

export type LinkReader = Pick<StripeGateway, 'listLinks'>;

export type Failure =
  | 'no-key'
  | 'timeout'
  | 'permission'
  | 'stripe'
  | 'link-missing'
  | 'link-ambiguous'
  | 'malformed'
  | 'unknown-workshop'
  | 'internal';
