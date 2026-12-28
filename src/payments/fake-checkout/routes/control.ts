import type { APIRoute } from 'astro';
import { clock, sell, snapshot, syncWorld } from '../core';
import { controlSchema } from '../parse';
import { findWorld, json, nowSeconds, type Found } from '../shell';

export const prerender = false;

const slugOf = (url: URL) => url.searchParams.get('slug') ?? undefined;

const view = (found: Found) =>
  found.found
    ? json(snapshot(found.world, clock(found.world, nowSeconds())))
    : found.response;

export const GET: APIRoute = async (context) =>
  view(await findWorld(context, slugOf(context.url)));

export const POST: APIRoute = async (context) => {
  const body = controlSchema.safeParse(
    await context.request.json().catch(() => null),
  );
  if (!body.success) return json({ error: body.error.message }, 400);
  const slug = slugOf(context.url);
  if (body.data.action === 'reset') {
    return view(await findWorld(context, slug, true, body.data.earlyPlaces));
  }
  const found = await findWorld(context, slug);
  if (!found.found) return found.response;
  const { world } = found;
  if (body.data.action === 'sell') {
    try {
      sell(world, body.data.places, body.data.tier);
    } catch (error) {
      return json({ error: (error as Error).message }, 409);
    }
  } else if (body.data.action === 'sync') {
    await syncWorld(world, new Date(clock(world, nowSeconds()) * 1000));
  } else {
    world.nowOverride = body.data.epoch;
  }
  return view(found);
};
