import type { Workshop } from '../lib/content-schema';
import { siteBase } from './desired';

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, v]) => v !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, v]) => [k, canonical(v)]),
    );
  }
  return value;
}

/**
 * Names the workshop file and site address a run was built from. The sync
 * writes it to the Stripe product before any other change, and the Worker
 * refuses to write when the product carries a different one.
 */
export async function generationOf(
  workshop: Workshop,
  siteUrl: string,
): Promise<string> {
  const bytes = new TextEncoder().encode(
    JSON.stringify(canonical({ workshop, siteUrl: siteBase(siteUrl) })),
  );
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 32);
}
