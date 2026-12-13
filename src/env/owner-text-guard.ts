import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { AstroIntegration } from 'astro';
import { loadEnv } from 'vite';
import {
  findPlaceholders,
  OWNER_MARKER,
  pageSchema,
} from '../lib/pages-schema';
import { parseEnvironment } from './parse';

export function ownerTextGuard(): AstroIntegration {
  return {
    name: 'owner-text-guard',
    hooks: {
      'astro:config:setup': ({ config, command }) => {
        const mode = command === 'dev' ? 'development' : 'production';
        const root = config.root.pathname;
        const { environment } = parseEnvironment(loadEnv(mode, root, ''));
        if (environment !== 'production') return;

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
        if (spots.length === 0) return;
        const names = [...new Set(spots.map((spot) => spot.name))].join(', ');
        throw new Error(
          `owner text guard: ${String(spots.length)} placeholder(s) remain (${OWNER_MARKER}) in ${names}`,
        );
      },
    },
  };
}
