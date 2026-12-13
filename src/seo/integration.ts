import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { AstroIntegration } from 'astro';
import { SHARE_IMAGE } from '../lib/seo';
import { renderShareImage } from '../lib/share-image';
import { loadWorkshops } from '../lib/workshop-files';

export function shareImage(): AstroIntegration {
  let workshopsDir = '';
  const render = () => {
    const [workshop] = loadWorkshops(workshopsDir);
    if (!workshop) {
      throw new Error('src/content/workshops has no workshop file');
    }
    return renderShareImage(workshop);
  };
  return {
    name: 'share-image',
    hooks: {
      'astro:config:setup': ({ config }) => {
        workshopsDir = fileURLToPath(
          new URL('src/content/workshops', config.root),
        );
      },
      'astro:server:setup': ({ server }) => {
        server.middlewares.use(SHARE_IMAGE.path, (_request, response) => {
          render().then(
            (png) => {
              response.setHeader('content-type', 'image/png');
              response.end(png);
            },
            (error: unknown) => {
              response.statusCode = 500;
              response.end(String(error));
            },
          );
        });
      },
      'astro:build:done': async ({ dir }) => {
        writeFileSync(new URL(`.${SHARE_IMAGE.path}`, dir), await render());
      },
    },
  };
}
