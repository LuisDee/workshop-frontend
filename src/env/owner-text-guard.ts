import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  findPlaceholders,
  OWNER_MARKER,
  pageSchema,
} from '../lib/pages-schema';
import type { AppEnvironment } from './guard';

export function ownerTextProblem(
  root: string,
  environment: AppEnvironment,
): string | undefined {
  if (environment !== 'production') return undefined;
  const dir = path.join(root, 'src/content/pages');
  const pages = readdirSync(dir)
    .filter((file) => file.endsWith('.json'))
    .map((name) => ({
      name,
      page: pageSchema.parse(
        JSON.parse(readFileSync(path.join(dir, name), 'utf8')),
      ),
    }));
  const spots = findPlaceholders(pages);
  if (spots.length === 0) return undefined;
  const names = [...new Set(spots.map((spot) => spot.name))].join(', ');
  return `owner text guard: ${String(spots.length)} placeholder(s) remain (${OWNER_MARKER}) in ${names}`;
}
