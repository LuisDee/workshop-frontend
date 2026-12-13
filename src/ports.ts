import { getCollection } from 'astro:content';
import {
  APP_ENV,
  OFFLINE,
  STRIPE_ACCOUNT_ID,
  STRIPE_API_HOST,
  STRIPE_SECRET_KEY,
} from 'astro:env/server';
import { STRIPE_PUBLISHABLE_KEY } from 'astro:env/client';
import { createBooking } from './booking';
import { createPayments } from './payments';
import { createRealGateway, createStripeClient } from './stripe/real';

export const payments = createPayments(OFFLINE, async () => ({
  env: {
    APP_ENV,
    OFFLINE: String(OFFLINE),
    STRIPE_SECRET_KEY,
    STRIPE_PUBLISHABLE_KEY,
    STRIPE_ACCOUNT_ID,
    STRIPE_API_HOST,
  },
  workshops: (await getCollection('workshops')).map((entry) => entry.data),
  createGateway: (key, apiHost) =>
    createRealGateway(key, createStripeClient(key, apiHost)),
}));
export const booking = createBooking(OFFLINE);
