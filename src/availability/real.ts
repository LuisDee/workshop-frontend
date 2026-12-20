import { createRealGateway, createStripeClient } from '../stripe/real';
import type { ReadGateway } from '../stripe/gateway';

export const TIMEOUT_MS = 3000;

export function createRealReader(key: string, apiHost?: string): ReadGateway {
  const client = createStripeClient(key, apiHost, {
    timeout: TIMEOUT_MS,
    maxNetworkRetries: 0,
  });
  return createRealGateway(key, client);
}
