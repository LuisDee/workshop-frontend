import type { AstroIntegration } from 'astro';
import { loadEnv } from 'vite';
import { parseEnvironment } from '../../env/parse';

export function offlineWorkshopBlock(): AstroIntegration {
  return {
    name: 'offline-workshop-block',
    hooks: {
      'astro:config:setup': ({ config, command, injectRoute }) => {
        const mode = command === 'dev' ? 'development' : 'production';
        const raw = loadEnv(mode, config.root.pathname, '');
        if (!parseEnvironment(raw).offline) return;
        injectRoute({
          pattern: '/offline/workshop-block/[state]',
          entrypoint: new URL('./route.astro', import.meta.url),
          prerender: true,
        });
      },
    },
  };
}
