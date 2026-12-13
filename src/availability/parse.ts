import { z } from 'astro/zod';
import type { Places } from './types';

const placesSchema = z
  .object({
    kind: z.literal('known'),
    limit: z.number().int().positive(),
    count: z.number().int().nonnegative(),
    left: z.number().int().nonnegative(),
    soldOut: z.boolean(),
    readAt: z.string(),
  })
  .refine(
    (p) =>
      p.left === Math.max(0, p.limit - p.count) &&
      p.soldOut === p.count >= p.limit &&
      !Number.isNaN(Date.parse(p.readAt)),
  );

export function parsePlaces(body: unknown): Places {
  const parsed = placesSchema.safeParse(body);
  return parsed.success ? parsed.data : { kind: 'unknown' };
}
