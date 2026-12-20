import type { APIContext } from 'astro';
import { env } from 'cloudflare:workers';
import { buildEmailRuntime } from '../../../email/runtime';
import { createD1RunLog } from '../../../record/d1-run-log';
import { createStatusHandler } from '../../../record/status-handler';

export const prerender = false;

const log = (line: Record<string, unknown>): void => {
  console.log(JSON.stringify(line));
};

export const GET = (context: APIContext): Promise<Response> =>
  createStatusHandler({
    runLog: createD1RunLog(env.DB),
    now: () => Math.floor(Date.now() / 1000),
    emails: () => buildEmailRuntime(env, { log }).counts(),
    log,
  })(context.request);

export const ALL = (): Response =>
  new Response('method not allowed', {
    status: 405,
    headers: { allow: 'GET', 'cache-control': 'no-store' },
  });
