import type { AppEnvironment } from '../env/guard';
import type { Workshop } from '../lib/content-schema';
import {
  KeyRefused,
  checkAccount,
  guardKey,
  type RawEnv,
} from '../stripe/guarded';
import type { ReadGateway } from '../stripe/gateway';
import { offlineReader } from './offline';
import { createRealReader } from './real';
import type { LinkReader } from './types';

export type { Failure, LinkReader, Places } from './types';

export interface ReaderSource {
  readonly offline: boolean;
  readonly key: string | undefined;
  readonly env: RawEnv;
  readonly workshop: Workshop;
  readonly now?: Date;
  readonly gateway?: ((key: string) => ReadGateway) | undefined;
}

const REFUSAL_TTL_MS = 5 * 60 * 1000;

const accountVerdictPerIsolate = new Map<string, Promise<string | undefined>>();

function verdictFor(
  gateway: ReadGateway,
  check: { key: string; environment: AppEnvironment },
): Promise<string | undefined> {
  const id = `${check.environment}|${check.key}`;
  const known = accountVerdictPerIsolate.get(id);
  if (known !== undefined) return known;
  const fresh = checkAccount(gateway, check.environment).then(
    (account) => account.refusal,
  );
  accountVerdictPerIsolate.set(id, fresh);
  fresh.then(
    (refusal) => {
      if (refusal !== undefined) {
        setTimeout(() => accountVerdictPerIsolate.delete(id), REFUSAL_TTL_MS);
      }
    },
    () => accountVerdictPerIsolate.delete(id),
  );
  return fresh;
}

export async function createLinkReader({
  offline,
  key,
  env,
  workshop,
  now,
  gateway = createRealReader,
}: ReaderSource): Promise<LinkReader | undefined> {
  if (offline) return offlineReader(workshop, now);
  if (key === undefined || key === '') return undefined;
  const guard = guardKey({ ...env, STRIPE_SECRET_KEY: key });
  if (!guard.ok) return undefined;
  const reader = gateway(guard.key);
  return {
    listLinks: async () => {
      const refusal = await verdictFor(reader, guard);
      if (refusal !== undefined) throw new KeyRefused(refusal);
      return reader.listLinks();
    },
    getCoupon: async (id) => {
      const refusal = await verdictFor(reader, guard);
      if (refusal !== undefined) throw new KeyRefused(refusal);
      return reader.getCoupon(id);
    },
  };
}
