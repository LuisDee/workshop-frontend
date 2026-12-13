import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
import { cacheCloudflare } from '@astrojs/cloudflare/cache';
import { schema } from './src/env/schema.ts';
import { environmentGuard } from './src/env/integration.ts';
import { fakeCheckout } from './src/payments/fake-checkout/integration.ts';
import { offlineWorkshopBlock } from './src/offline/workshop-block/integration.ts';

export default defineConfig({
  adapter: cloudflare({ inspectorPort: false }),
  prerenderConflictBehavior: 'error',
  cache: { provider: cacheCloudflare() },
  security: {
    csp: {
      directives: [
        "default-src 'self'",
        "img-src 'self' data:",
        "media-src 'self'",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ],
    },
  },
  integrations: [environmentGuard(), fakeCheckout(), offlineWorkshopBlock()],
  env: { schema, validateSecrets: true },
});
