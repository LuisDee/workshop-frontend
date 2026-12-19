import {
  PINNED_ACCOUNTS,
  checkEnvironment,
  type EnvironmentConfig,
} from '../env/guard';
import { readOnly, type StripeGateway } from './gateway';

/**
 * The checks every sync run passes before its first write: the environment
 * guard (key mode, account pin, API host), a key present, and a key that
 * belongs to the account pinned for this environment. The command line and the
 * scheduled Worker both call this.
 */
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
