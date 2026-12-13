import type { APIContext } from 'astro';
import { getEntry } from 'astro:content';
import { OFFLINE, STRIPE_SECRET_KEY } from 'astro:env/server';
import { createLinkReader } from '../../../availability';
import { readPlaces } from '../../../availability/read';
import { TIMEOUT_MS } from '../../../availability/real';
import type { Failure, Places } from '../../../availability/types';

export const prerender = false;

const log = (line: Record<string, unknown>) => {
  console.log(JSON.stringify(line));
};

const answer = (places: Places) => Response.json(places);

function unknown(reason: Failure): Response {
  log({ event: 'availability', outcome: 'unknown', reason });
  return answer({ kind: 'unknown' });
}

export async function GET(context: APIContext): Promise<Response> {
  const entry = await getEntry('workshops', context.params.slug ?? '');
  if (entry === undefined) {
    context.cache.set(false);
    return unknown('unknown-workshop');
  }
  const workshop = entry.data;
  const reader = await createLinkReader({
    offline: OFFLINE,
    key: STRIPE_SECRET_KEY,
    workshop,
  });
  if (reader === undefined) {
    context.cache.set(false);
    return unknown('no-key');
  }
  const places = await readPlaces(reader, workshop.stripeLookupKey, {
    timeoutMs: TIMEOUT_MS,
    log,
  });
  context.cache.set(places.kind === 'known' ? { maxAge: 60 } : false);
  return answer(places);
}
