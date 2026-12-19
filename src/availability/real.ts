import Stripe from 'stripe';
import { API_VERSION, createRealGateway } from '../stripe/real';
import type { ReadGateway } from '../stripe/gateway';

export const TIMEOUT_MS = 3000;

export function createRealReader(key: string): ReadGateway {
  const client = new Stripe(key, {
    apiVersion: API_VERSION,
    timeout: TIMEOUT_MS,
    maxNetworkRetries: 0,
  });
  return createRealGateway(key, client);
}
