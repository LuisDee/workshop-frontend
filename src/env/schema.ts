import { envField } from 'astro/config';
import { APP_ENVIRONMENTS } from './guard';

export const schema = {
  SOURCE_DATE_EPOCH: envField.string({
    context: 'server',
    access: 'public',
    optional: true,
  }),
  APP_ENV: envField.enum({
    context: 'server',
    access: 'public',
    values: [...APP_ENVIRONMENTS],
    default: 'development',
  }),
  OFFLINE: envField.boolean({
    context: 'server',
    access: 'public',
    default: true,
  }),
  SALES_OPEN: envField.boolean({
    context: 'server',
    access: 'public',
    default: true,
  }),
  STRIPE_SECRET_KEY: envField.string({
    context: 'server',
    access: 'secret',
    optional: true,
  }),
  STRIPE_WEBHOOK_SECRET: envField.string({
    context: 'server',
    access: 'secret',
    optional: true,
  }),
  STRIPE_PUBLISHABLE_KEY: envField.string({
    context: 'client',
    access: 'public',
    optional: true,
  }),
  STRIPE_ACCOUNT_ID: envField.string({
    context: 'server',
    access: 'public',
    optional: true,
  }),
  STRIPE_API_HOST: envField.string({
    context: 'server',
    access: 'public',
    optional: true,
  }),
};
