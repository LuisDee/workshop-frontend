import { readFileSync } from 'node:fs';
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import cloudflare from '@astrojs/cloudflare';
import { cacheCloudflare } from '@astrojs/cloudflare/cache';
import { schema } from './src/env/schema.ts';
import { environmentGuard } from './src/env/integration.ts';
import { fakeCheckout } from './src/payments/fake-checkout/integration.ts';
import { offlineWorkshopBlock } from './src/offline/workshop-block/integration.ts';
import { shareImage } from './src/seo/integration.ts';
import { siteSchema } from './src/lib/content-schema.ts';

const { url } = siteSchema.parse(
  JSON.parse(
    readFileSync(new URL('./src/content/site.json', import.meta.url), 'utf8'),
  ),
);

export default defineConfig({
  site: url,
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
  integrations: [
    environmentGuard(),
    fakeCheckout(),
    sitemap({
      filter: (page) => !new URL(page).pathname.startsWith('/admin/'),
    }),
    shareImage(),
    offlineWorkshopBlock(),
  ],
  env: { schema, validateSecrets: true },
});
