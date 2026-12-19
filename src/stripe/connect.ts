import {
  PINNED_ACCOUNTS,
  checkEnvironment,
  type AppEnvironment,
  type EnvironmentConfig,
} from '../env/guard';
import { readOnly, type StripeGateway } from './gateway';

export async function assertPinned(
  gateway: StripeGateway,
  environment: AppEnvironment,
) {
  const account = await readOnly(gateway).account();
  const pinned = PINNED_ACCOUNTS[environment];
  if (account.id !== pinned) {
    throw new Error(
      `the key belongs to ${account.id}, but ${environment} is pinned to ${String(pinned)}`,
    );
  }
  return account;
}

export async function connectGateway(
  config: EnvironmentConfig,
  createGateway: (secretKey: string) => StripeGateway,
) {
  const { environment } = config;
  const guard = checkEnvironment({ ...config, offline: true });
  if (!guard.ok) throw new Error(guard.message);
  if (config.stripeSecretKey === undefined) {
    throw new Error('STRIPE_SECRET_KEY is missing');
  }
  const gateway = createGateway(config.stripeSecretKey);
  const writesBefore = gateway.writeCalls;
  const account = await assertPinned(gateway, environment);
  return { gateway, writesBefore, account };
}
