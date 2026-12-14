import {
  APP_ENVIRONMENTS,
  isAppEnvironment,
  type EnvironmentConfig,
} from './guard';

const blank = (value: string | undefined) =>
  value === undefined || value === '' ? undefined : value;

export function parseEnvironment(
  raw: Readonly<Record<string, string | undefined>>,
): EnvironmentConfig {
  const environment = blank(raw.APP_ENV) ?? 'development';
  if (!isAppEnvironment(environment)) {
    throw new Error(
      `environment guard: APP_ENV must be one of ${APP_ENVIRONMENTS.join(', ')}`,
    );
  }
  const offline = blank(raw.OFFLINE) ?? 'true';
  if (offline !== 'true' && offline !== 'false') {
    throw new Error(`environment guard: OFFLINE must be "true" or "false"`);
  }
  return {
    environment,
    offline: offline === 'true',
    stripeSecretKey: blank(raw.STRIPE_SECRET_KEY),
    stripePublishableKey: blank(raw.STRIPE_PUBLISHABLE_KEY),
    stripeAccountId: blank(raw.STRIPE_ACCOUNT_ID),
    stripeApiHost: blank(raw.STRIPE_API_HOST),
  };
}
