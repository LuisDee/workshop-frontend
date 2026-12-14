import type { APIContext } from 'astro';
import { createClientErrorHandler } from '../../errors/handler';

export const prerender = false;

const handle = createClientErrorHandler({
  log: (line) => {
    console.error(JSON.stringify(line));
  },
});

export const POST = (context: APIContext): Promise<Response> =>
  handle(context.request);
