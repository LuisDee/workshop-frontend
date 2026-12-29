import type { APIContext } from 'astro';
import { STRIPE_WEBHOOK_SECRET } from 'astro:env/server';
import { env } from 'cloudflare:workers';
import { waitUntilFrom } from '../../../email/wait-until';
import { buildEmailRuntime } from '../../../email/runtime';
import { createD1Ledger } from '../../../record/d1-ledger';
import { createWebhookHandler } from '../../../record/webhook';

export const prerender = false;

const waitUntilHook = (locals: unknown) => {
  const waitUntil = waitUntilFrom(locals);
  return waitUntil === undefined ? {} : { waitUntil };
};

const log = (line: Record<string, unknown>): void => {
  console.log(JSON.stringify(line));
};

export const POST = (context: APIContext): Promise<Response> => {
  const email = buildEmailRuntime(env, { log });
  return createWebhookHandler({
    secret: STRIPE_WEBHOOK_SECRET,
    ledger: createD1Ledger(env.DB),
    now: () => Date.now(),
    log,
    ...(email.mode === 'off'
      ? {}
      : {
          afterStored: async ({ sessionId }) => {
            await email.drainSession(sessionId);
          },
          afterEmailChange: async () => {
            await email.drainDue();
          },
          ...waitUntilHook(context.locals),
        }),
  })(context.request);
};

export const ALL = (): Response =>
  new Response('method not allowed', {
    status: 405,
    headers: { allow: 'POST' },
  });
