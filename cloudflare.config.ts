import { bindings, defineConfig, triggers } from 'cf/config';

export default defineConfig(({ isPreview }) => ({
  worker: {
    name: 'workshop-frontend',
    entrypoint: './src/worker.ts',
    compatibilityDate: '2026-12-12',
    triggers: isPreview ? [] : [triggers.scheduled({ schedule: '* * * * *' })],
    assets: {
      notFoundHandling: '404-page',
      runWorkerFirst: ['/offline/*', '/api/*'],
    },
    observability: { enabled: true, redactQueryString: true },
    env: {
      STRIPE_SECRET_KEY: bindings.secret(),
      STRIPE_WEBHOOK_SECRET: bindings.secret(),
      DB: bindings.d1({ name: 'workshop-payments' }),
    },
  },
}));
