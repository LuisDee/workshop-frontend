export const ADMIN_PREFIX = '/admin/';

export const ADMIN_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex',
  'Referrer-Policy': 'no-referrer',
} as const;

export function isAdminPath(pathname: string): boolean {
  return pathname === '/admin' || pathname.startsWith(ADMIN_PREFIX);
}

export function withAdminHeaders(response: Response): Response {
  const set = (target: Response) => {
    for (const [name, value] of Object.entries(ADMIN_HEADERS)) {
      target.headers.set(name, value);
    }
    return target;
  };
  try {
    return set(response);
  } catch {
    return set(new Response(response.body, response));
  }
}
