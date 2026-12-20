import { handle } from '@astrojs/cloudflare/handler';
import Stripe from 'stripe';
import { isAppEnvironment } from './env/guard';
import {
  assertUniqueSlugs,
  siteSchema,
  workshopSchema,
} from './lib/content-schema';
import { createRealGateway, createStripeClient } from './stripe/real';
import { runCutoffSync } from './stripe/scheduled';
import site from './content/site.json';

const files = import.meta.glob<unknown>('./content/workshops/*.json', {
  eager: true,
  import: 'default',
});

interface WorkerEnv {
  readonly APP_ENV?: string;
  readonly STRIPE_SECRET_KEY?: string;
}

export default {
  fetch: handle,
  async scheduled(_controller: unknown, env: WorkerEnv): Promise<void> {
    const environment = env.APP_ENV ?? 'development';
    if (!isAppEnvironment(environment)) {
      throw new Error(
        `APP_ENV must be a known environment, got ${environment}`,
      );
    }
    const parsed = siteSchema.parse(site);
    const workshops = Object.values(files).map((file) =>
      workshopSchema.parse(file),
    );
    assertUniqueSlugs(workshops);
    const siteUrl =
      environment === 'production' ? parsed.url : parsed.sandboxUrl;
    if (siteUrl === undefined)
      throw new Error('no site url for this environment');
    await runCutoffSync({
      key: env.STRIPE_SECRET_KEY,
      environment,
      now: new Date(),
      workshops,
      siteUrl,
      createGateway: (key) =>
        createRealGateway(
          key,
          createStripeClient(key, undefined, {
            httpClient: Stripe.createFetchHttpClient(),
          }),
        ),
    });
  },
};
