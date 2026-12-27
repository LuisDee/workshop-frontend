import type { StripeGateway } from '../stripe/gateway';

export type Places =
  | {
      kind: 'known';
      limit: number;
      count: number;
      left: number;
      soldOut: boolean;
      tier?: 'early' | 'standard';
      readAt: string;
    }
  | { kind: 'closed'; readAt: string }
  | { kind: 'unknown' };

export type LinkReader = Pick<StripeGateway, 'listLinks'> &
  Partial<Pick<StripeGateway, 'getCoupon'>>;

export type Failure =
  | 'no-key'
  | 'refused'
  | 'timeout'
  | 'permission'
  | 'stripe'
  | 'link-missing'
  | 'malformed'
  | 'settling'
  | 'unknown-workshop'
  | 'internal';
