import Stripe from 'stripe';
import { isAppEnvironment } from './env/guard';
import {
  assertUniqueSlugs,
  siteSchema,
  workshopSchema,
} from './lib/content-schema';
import { buildEmailRuntime, type EmailEnv } from './email/runtime';
import { createRealGateway, createStripeClient } from './stripe/real';
import { runReconcileFromEnv } from './record/scheduled';
import type { ReconcileEnv } from './record/scheduled';
import { runCutoffSync } from './stripe/scheduled';
import site from './content/site.json';

const files = import.meta.glob<unknown>('./content/workshops/*.json', {
  eager: true,
  import: 'default',
});

const MINUTE_CRON = '* * * * *';

export interface WorkerEnv extends ReconcileEnv, EmailEnv {
  readonly APP_ENV?: string;
  readonly RECONCILE_CRON?: string;
  readonly STRIPE_SECRET_KEY?: string;
}

export interface ScheduledController {
  readonly cron: string;
  readonly scheduledTime: number;
}

export interface ScheduledJobs {
  reconcile(env: WorkerEnv, scheduledTime: number): Promise<unknown>;
  cutoff(env: WorkerEnv): Promise<unknown>;
  email(env: WorkerEnv): Promise<unknown>;
}

async function runCutoff(env: WorkerEnv): Promise<void> {
  const environment = env.APP_ENV ?? 'development';
  if (!isAppEnvironment(environment)) {
    throw new Error(`APP_ENV must be a known environment, got ${environment}`);
  }
  const parsed = siteSchema.parse(site);
  const workshops = Object.values(files).map((file) =>
    workshopSchema.parse(file),
  );
  assertUniqueSlugs(workshops);
  const siteUrl = environment === 'production' ? parsed.url : parsed.sandboxUrl;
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
}

export const defaultJobs: ScheduledJobs = {
  reconcile: (env, scheduledTime) => runReconcileFromEnv(env, scheduledTime),
  cutoff: runCutoff,
  email: (env) => buildEmailRuntime(env).drainDue(),
};

export async function runScheduled(
  controller: ScheduledController,
  env: WorkerEnv,
  jobs: ScheduledJobs = defaultJobs,
): Promise<void> {
  if (typeof env.RECONCILE_CRON !== 'string' || env.RECONCILE_CRON === '') {
    throw new Error(
      `RECONCILE_CRON is not set on the Worker, so the firing "${controller.cron}" cannot be told apart`,
    );
  }
  if (controller.cron === env.RECONCILE_CRON) {
    await jobs.reconcile(env, controller.scheduledTime);
    return;
  }
  if (controller.cron !== MINUTE_CRON) {
    throw new Error(
      `the firing "${controller.cron}" is neither the reconcile cron "${env.RECONCILE_CRON}" nor the minute cron "${MINUTE_CRON}"`,
    );
  }
  const results = await Promise.allSettled([
    (async () => jobs.cutoff(env))(),
    (async () => jobs.email(env))(),
  ]);
  const failures = results.flatMap((result) =>
    result.status === 'rejected' ? [result.reason as unknown] : [],
  );
  if (failures.length === 1) throw failures[0];
  if (failures.length > 1) {
    throw new AggregateError(failures, 'more than one scheduled job failed');
  }
}
