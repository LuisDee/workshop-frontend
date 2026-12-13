import { z } from 'astro/zod';
import { CHECKOUT_PATHS } from './types';

export const PATH_COOKIE = 'offline_checkout_path';
export const WORLD_COOKIE = 'offline_world';

export const pathSchema = z.enum(CHECKOUT_PATHS).default('success');

export const worldIdSchema = z.uuid();

export const payFormSchema = z.object({
  session: z.string().min(1),
  back: z.string().default('/'),
});

export const controlSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('reset') }),
  z.strictObject({ action: z.literal('sell'), places: z.int().positive() }),
  z.strictObject({
    action: z.literal('setNow'),
    epoch: z.int().nonnegative().nullable(),
  }),
]);

/** A path on this origin, or `/` for anything else. */
export function sameOriginPath(raw: string | null, origin: string): string {
  if (raw === null || raw === '') return '/';
  try {
    const url = new URL(raw, origin);
    if (url.origin !== origin) return '/';
    return `${url.pathname}${url.search}`;
  } catch {
    return '/';
  }
}
