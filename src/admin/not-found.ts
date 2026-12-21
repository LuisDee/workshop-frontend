export async function notFound(
  assets: { fetch(request: Request): Promise<Response> },
  origin: URL,
): Promise<Response> {
  try {
    const page = await assets.fetch(new Request(new URL('/404', origin)));
    return new Response(page.body, {
      status: 404,
      headers: { 'content-type': 'text/html; charset=utf-8' },
    });
  } catch {
    return new Response('Not found', { status: 404 });
  }
}
