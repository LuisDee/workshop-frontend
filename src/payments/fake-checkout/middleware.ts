import { defineMiddleware } from 'astro:middleware';
import headersFile from '../../../public/_headers?raw';
import { headersForAllPaths } from './headers';

const standard = headersForAllPaths(headersFile);

/**
 * Cloudflare applies `_headers` to static files only. Once the build has a
 * worker, its own responses, a 404 included, need the same headers.
 */
export const onRequest = defineMiddleware(async (_context, next) => {
  const response = await next();
  for (const [name, value] of standard) {
    if (!response.headers.has(name)) response.headers.set(name, value);
  }
  return response;
});
