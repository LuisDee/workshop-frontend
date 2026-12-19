import {
  PINNED_ACCOUNTS,
  checkEnvironment,
  type AppEnvironment,
} from '../env/guard';
import { parseEnvironment } from '../env/parse';
import type { ReadGateway } from './gateway';

export type RawEnv = Readonly<Record<string, string | undefined>>;

export type RefusedRule = 'mode' | 'account';

export class KeyRefused extends Error {
  readonly rule: RefusedRule = 'account';
}

export type KeyCheck =
  | {
      readonly ok: true;
      readonly key: string;
      readonly environment: AppEnvironment;
      readonly apiHost: string | undefined;
    }
  | {
      readonly ok: false;
      readonly message: string;
      readonly rule: RefusedRule;
    };

export function guardKey(env: RawEnv): KeyCheck {
  try {
    const config = parseEnvironment(env);
    const verdict = checkEnvironment({ ...config, offline: false });
    if (!verdict.ok) {
      return {
        ok: false,
        message: verdict.message,
        rule: verdict.rule === 'account-pinned' ? 'account' : 'mode',
      };
    }
    if (config.stripeSecretKey === undefined) {
      return {
        ok: false,
        message: 'STRIPE_SECRET_KEY is missing',
        rule: 'mode',
      };
    }
    return {
      ok: true,
      key: config.stripeSecretKey,
      environment: config.environment,
      apiHost: config.stripeApiHost,
    };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : String(error),
      rule: 'mode',
    };
  }
}

export async function checkAccount(
  gateway: Pick<ReadGateway, 'account'>,
  environment: AppEnvironment,
): Promise<{ readonly id: string; readonly refusal: string | undefined }> {
  const { id } = await gateway.account();
  const pinned = PINNED_ACCOUNTS[environment];
  return {
    id,
    refusal:
      id === pinned
        ? undefined
        : `the key belongs to ${id}, but ${environment} is pinned to ${String(pinned)}`,
  };
}
