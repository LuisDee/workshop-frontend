import type { APIContext } from 'astro';
import { env } from 'cloudflare:workers';
import { createD1RunLog } from '../../../record/d1-run-log';
import { createStatusHandler } from '../../../record/status-handler';

export const prerender = false;

export const GET = (context: APIContext): Promise<Response> =>
  createStatusHandler({
    runLog: createD1RunLog(env.DB),
    now: () => Math.floor(Date.now() / 1000),
    log: (line) => {
      console.log(JSON.stringify(line));
    },
  })(context.request);

export const ALL = (): Response =>
  new Response('method not allowed', {
    status: 405,
    headers: { allow: 'GET', 'cache-control': 'no-store' },
  });
