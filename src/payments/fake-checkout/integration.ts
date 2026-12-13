import type { AstroIntegration } from 'astro';
import { loadEnv } from 'vite';
import { parseEnvironment } from '../../env/parse';

export function fakeCheckout(): AstroIntegration {
  return {
    name: 'fake-checkout',
    hooks: {
      'astro:config:setup': ({
        config,
        command,
        injectRoute,
        addMiddleware,
      }) => {
        const mode = command === 'dev' ? 'development' : 'production';
        const raw = loadEnv(mode, config.root.pathname, '');
        if (!parseEnvironment(raw).offline) return;
        addMiddleware({
          entrypoint: new URL('./middleware.ts', import.meta.url),
          order: 'post',
        });
        injectRoute({
          pattern: '/offline/checkout/[slug]',
          entrypoint: new URL('./routes/checkout.ts', import.meta.url),
          prerender: false,
        });
        injectRoute({
          pattern: '/offline/availability/[slug]',
          entrypoint: new URL('./routes/availability.ts', import.meta.url),
          prerender: false,
        });
        injectRoute({
          pattern: '/offline/checkout-control',
          entrypoint: new URL('./routes/control.ts', import.meta.url),
          prerender: false,
        });
      },
    },
  };
}
