import type { APIContext } from 'astro';
import { getEntry } from 'astro:content';
import { OFFLINE, STRIPE_SECRET_KEY } from 'astro:env/server';
import { createAvailabilityHandler } from '../../../availability/handler';

export const prerender = false;

const handle = createAvailabilityHandler({
  findWorkshop: async (slug) => (await getEntry('workshops', slug))?.data,
  offline: OFFLINE,
  key: STRIPE_SECRET_KEY,
  log: (line) => {
    console.log(JSON.stringify(line));
  },
});

export const GET = (context: APIContext): Promise<Response> => handle(context);
