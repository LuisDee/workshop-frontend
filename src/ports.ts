import { OFFLINE } from 'astro:env/server';
import { createBooking } from './booking';
import { createPayments } from './payments';

export const payments = createPayments(OFFLINE);
export const booking = createBooking(OFFLINE);
