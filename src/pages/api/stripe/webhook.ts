import type { APIContext } from 'astro';
import { STRIPE_WEBHOOK_SECRET } from 'astro:env/server';
import { env } from 'cloudflare:workers';
import { createD1Ledger } from '../../../record/d1-ledger';
import { createWebhookHandler } from '../../../record/webhook';

export const prerender = false;

export const POST = (context: APIContext): Promise<Response> =>
  createWebhookHandler({
    secret: STRIPE_WEBHOOK_SECRET,
    ledger: createD1Ledger(env.DB),
    now: () => Date.now(),
    log: (line) => {
      console.log(JSON.stringify(line));
    },
  })(context.request);

export const ALL = (): Response =>
  new Response('method not allowed', {
    status: 405,
    headers: { allow: 'POST' },
  });
