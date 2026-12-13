import { z } from 'astro/zod';
import { TIERS } from '../../stripe/model';
import { CHECKOUT_PATHS } from './types';

export const PATH_COOKIE = 'offline_checkout_path';
export const WORLD_COOKIE = 'offline_world';

export const pathSchema = z.enum(CHECKOUT_PATHS).default('success');

/** A checkout address that names no tier is the standard link. */
export const tierSchema = z.enum(TIERS).catch('standard');

export const worldIdSchema = z.uuid();

export const payFormSchema = z.object({
  session: z.string().min(1),
  back: z.string().default('/'),
});

export const controlSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('reset') }),
  z.strictObject({
    action: z.literal('sell'),
    places: z.int().positive(),
    tier: z.enum(TIERS).default('early'),
  }),
  z.strictObject({ action: z.literal('sync') }),
  z.strictObject({
    action: z.literal('setNow'),
    epoch: z.int().nonnegative().nullable(),
  }),
]);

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
