import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'astro/zod';
import {
  assertUniqueSlugs,
  workshopSchema,
  type Workshop,
} from './content-schema';

export function loadWorkshops(dir: string): Workshop[] {
  const workshops = readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => {
      const parsed = workshopSchema.safeParse(
        JSON.parse(readFileSync(path.join(dir, name)).toString()),
      );
      if (!parsed.success) {
        throw new Error(`${name}: ${z.prettifyError(parsed.error)}`);
      }
      return parsed.data;
    });
  assertUniqueSlugs(workshops);
  return workshops;
}
