import { z } from 'astro/zod';
import {
  FRESH_MS,
  availabilityLine,
  availabilityText,
  type Read,
} from '../lib/availability-line';
import type { Places } from './types';

const TIMEOUT_MS = 3000;

const placesSchema = z.object({
  kind: z.literal('known'),
  limit: z.number().int().positive(),
  count: z.number().int().nonnegative(),
});

const UNKNOWN: Places = { kind: 'unknown' };

async function fetchPlaces(url: string): Promise<Places> {
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) return UNKNOWN;
    const parsed = placesSchema.safeParse(await response.json());
    return parsed.success ? parsed.data : UNKNOWN;
  } catch {
    return UNKNOWN;
  }
}

const element = document.querySelector<HTMLElement>(
  '[data-testid="availability"]',
);
const url = element?.dataset.availabilityUrl;

if (element && url) {
  let read: Read | undefined;
  let expiry: ReturnType<typeof setTimeout> | undefined;
  let latest = 0;

  const render = () => {
    const line = availabilityLine(read, Date.now());
    element.dataset.state = line.kind;
    element.textContent = availabilityText(line);
  };

  const refresh = async () => {
    latest += 1;
    const mine = latest;
    const requestedAt = Date.now();
    const places = await fetchPlaces(url);
    if (mine !== latest) return;
    read = { places, fetchedAt: requestedAt };
    render();
    clearTimeout(expiry);
    expiry = setTimeout(render, FRESH_MS + 1);
  };

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void refresh();
  });
  void refresh();
}
