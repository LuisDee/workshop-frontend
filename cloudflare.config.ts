import { bindings, defineConfig, triggers } from 'cf/config';
import { RECONCILE_CRON } from './src/record/cron.ts';
import { paymentDatabase } from './src/record/databases.ts';

/** The real site's addresses. A preview keeps its workers.dev address. */
export const LIVE_DOMAINS = ['stephxdeja.com', 'www.stephxdeja.com'];

export default defineConfig(({ isPreview }) => ({
  worker: {
    name: 'workshop-frontend',
    ...(isPreview ? {} : { domains: LIVE_DOMAINS }),
    entrypoint: './src/worker.ts',
    compatibilityDate: '2026-12-12',
    triggers: isPreview
      ? []
      : [
          triggers.scheduled({ schedule: '* * * * *' }),
          triggers.scheduled({ schedule: RECONCILE_CRON }),
        ],
    assets: {
      notFoundHandling: '404-page',
      runWorkerFirst: ['/offline/*', '/api/*', '/admin', '/admin/*'],
    },
    observability: { enabled: true, redactQueryString: true },
    env: {
      STRIPE_SECRET_KEY: bindings.secret(),
      STRIPE_WEBHOOK_SECRET: bindings.secret(),
      ACCESS_TEAM_DOMAIN: bindings.secret(),
      ACCESS_AUDIENCE: bindings.secret(),
      ACCESS_ALLOWED_EMAILS: bindings.secret(),
      EMAIL_MODE: bindings.secret(),
      EMAIL_FROM: bindings.secret(),
      RESEND_API_KEY: bindings.secret(),
      ORGANISER_EMAILS: bindings.secret(),
      RECONCILE_CRON: bindings.text(RECONCILE_CRON),
      // The real site's scheduled handlers read these at run time. They are
      // secrets, not text, because `cf` hands a text binding's value to every
      // build, where it would override the build's own environment. The go-live
      // job uploads both. A preview declares neither and reads its own values.
      ...(isPreview
        ? {}
        : { APP_ENV: bindings.secret(), STRIPE_ACCOUNT_ID: bindings.secret() }),
      DB: bindings.d1(paymentDatabase(isPreview)),
    },
  },
}));
