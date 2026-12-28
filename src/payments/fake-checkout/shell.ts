import type { APIContext } from 'astro';
import { getCollection } from 'astro:content';
import { createWorld } from './core';
import { PATH_COOKIE, WORLD_COOKIE, pathSchema, worldIdSchema } from './parse';
import type { CheckoutPath, World } from './types';
import { forget, worldFor } from './worlds';

type Context = Pick<APIContext, 'cookies' | 'url'>;

export const nowSeconds = () => Math.floor(Date.now() / 1000);

const headers = {
  'Cache-Control': 'no-store',
  'Content-Security-Policy':
    "default-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
};

export const html = (body: string, status = 200) =>
  new Response(body, {
    status,
    headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' },
  });

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, 'Content-Type': 'application/json' },
  });

export const redirect = (url: string) =>
  new Response(null, { status: 303, headers: { ...headers, Location: url } });

export function pathOf(context: Context): CheckoutPath | undefined {
  const parsed = pathSchema.safeParse(context.cookies.get(PATH_COOKIE)?.value);
  return parsed.success ? parsed.data : undefined;
}

function worldIdOf(context: Context): string {
  const known = worldIdSchema.safeParse(
    context.cookies.get(WORLD_COOKIE)?.value,
  );
  if (known.success) return known.data;
  const id = crypto.randomUUID();
  context.cookies.set(WORLD_COOKIE, id, {
    path: '/',
    sameSite: 'lax',
    httpOnly: true,
  });
  return id;
}

export type Found =
  | { readonly found: true; readonly world: World }
  | { readonly found: false; readonly response: Response };

export async function findWorld(
  context: Context,
  slug: string | undefined,
  fresh = false,
  earlyPlaces?: number,
): Promise<Found> {
  const workshops = await getCollection('workshops');
  const entry =
    slug === undefined
      ? workshops[0]
      : workshops.find((workshop) => workshop.data.slug === slug);
  if (entry === undefined) {
    return {
      found: false,
      response: html('<h1>No such workshop</h1>', 404),
    };
  }
  const workshop = entry.data;
  if (
    earlyPlaces !== undefined &&
    (!workshop.earlyBird || earlyPlaces > workshop.capacity)
  ) {
    return {
      found: false,
      response: json({ error: 'invalid early places' }, 400),
    };
  }
  const fixture =
    earlyPlaces !== undefined && workshop.earlyBird
      ? {
          ...workshop,
          earlyBird: { ...workshop.earlyBird, places: earlyPlaces },
        }
      : workshop;
  const key = `${worldIdOf(context)}/${entry.data.slug}`;
  if (fresh) forget(key);
  const world = await worldFor(key, () =>
    createWorld(fixture, context.url.origin),
  );
  return { found: true, world };
}
