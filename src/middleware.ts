import { defineMiddleware } from 'astro:middleware';
import { isAdminPath, withAdminHeaders } from './admin/headers';
import { withSecurityHeaders } from './headers';

export const onRequest = defineMiddleware(async (context, next) => {
  const response = await next();
  return withSecurityHeaders(
    isAdminPath(context.url.pathname) ? withAdminHeaders(response) : response,
  );
});
