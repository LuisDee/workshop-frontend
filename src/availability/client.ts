import {
  availabilityLine,
  availabilityText,
  staleAt,
  type Read,
} from '../lib/availability-line';
import { reportError } from '../errors/client';
import { ticket } from './ticket';
import { UNKNOWN, parsePlaces } from './parse';
import type { Places } from './types';

const TIMEOUT_MS = 3000;

function failed(reason: string): Places {
  reportError('availability', `availability ${reason}`);
  return UNKNOWN;
}

async function fetchPlaces(url: string): Promise<Places> {
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) return failed(`answered ${String(response.status)}`);
    return parsePlaces(await response.json());
  } catch {
    return failed('fetch failed');
  }
}

const element = document.querySelector<HTMLElement>(
  '[data-testid="availability"]',
);
const url = element?.dataset.availabilityUrl;
const follow = document.querySelector<HTMLElement>(
  '[data-testid="sold-out-follow"]',
);

if (element && url) {
  let read: Read | undefined;
  let expiry: ReturnType<typeof setTimeout> | undefined;
  let latest = 0;
  let newestReadAt = -Infinity;
  const updateTicket = ticket(element);

  const render = () => {
    const line = availabilityLine(read, Date.now());
    updateTicket?.(
      line.kind === 'left' && read?.places.kind === 'known'
        ? read.places.tier
        : undefined,
    );
    element.dataset.state = line.kind;
    const soldOut = line.kind === 'sold-out';
    element.textContent = soldOut ? availabilityText(line) : '';
    element.hidden = !soldOut;
    if (follow) follow.hidden = !soldOut;
    element.dataset.read = 'true';
  };

  const refresh = async () => {
    if (latest > 0) render();
    latest += 1;
    const mine = latest;
    const requestedAt = Date.now();
    const places = await fetchPlaces(url);
    if (mine !== latest) return;
    // A newer request can hit an older cache entry after a tab returns.
    const stamp = places.kind === 'unknown' ? NaN : Date.parse(places.readAt);
    read = {
      places: stamp < newestReadAt ? UNKNOWN : places,
      fetchedAt: requestedAt,
    };
    if (availabilityLine(read, Date.now()).kind !== 'limited')
      newestReadAt = stamp;
    render();
    clearTimeout(expiry);
    expiry = setTimeout(render, Math.max(0, staleAt(read) - Date.now() + 1));
  };

  window.addEventListener('pageshow', (event) => {
    if (event.persisted) void refresh();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void refresh();
  });
  void refresh();
}
