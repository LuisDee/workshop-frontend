import { bindings, defineConfig } from 'cf/config';

export default defineConfig({
  worker: {
    name: 'workshop-frontend',
    compatibilityDate: '2026-12-12',
    assets: {
      notFoundHandling: '404-page',
      runWorkerFirst: ['/offline/*'],
    },
    env: { STRIPE_SECRET_KEY: bindings.secret() },
  },
});
