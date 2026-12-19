import {
  PINNED_ACCOUNTS,
  checkEnvironment,
  type EnvironmentConfig,
} from '../env/guard';
import { readOnly, type StripeGateway } from './gateway';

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
  const pinned = PINNED_ACCOUNTS[environment];
  const gateway = createGateway(config.stripeSecretKey);
  const writesBefore = gateway.writeCalls;
  const account = await readOnly(gateway).account();
  if (account.id !== pinned) {
    throw new Error(
      `the key belongs to ${account.id}, but ${environment} is pinned to ${String(pinned)}`,
    );
  }
  return { gateway, writesBefore, account };
}
