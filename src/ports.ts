import { getCollection } from 'astro:content';
import {
  APP_ENV,
  OFFLINE,
  STRIPE_ACCOUNT_ID,
  STRIPE_SECRET_KEY,
} from 'astro:env/server';
import { STRIPE_PUBLISHABLE_KEY } from 'astro:env/client';
import { createBooking } from './booking';
import { createPayments } from './payments';
import { createRealGateway } from './stripe/real';

export const payments = createPayments(OFFLINE, async () => ({
  env: {
    APP_ENV,
    OFFLINE: String(OFFLINE),
    STRIPE_SECRET_KEY,
    STRIPE_PUBLISHABLE_KEY,
    STRIPE_ACCOUNT_ID,
  },
  workshops: (await getCollection('workshops')).map((entry) => entry.data),
  createGateway: createRealGateway,
}));
export const booking = createBooking(OFFLINE);
