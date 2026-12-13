import Stripe from 'stripe';
import { API_VERSION, createRealGateway } from '../stripe/real';
import type { LinkReader } from './types';

export const TIMEOUT_MS = 3000;

export function createRealReader(key: string): LinkReader {
  const client = new Stripe(key, {
    apiVersion: API_VERSION,
    timeout: TIMEOUT_MS,
    maxNetworkRetries: 0,
  });
  return createRealGateway(key, client);
}
