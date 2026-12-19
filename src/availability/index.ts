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
  readonly gateway?: ((key: string) => ReadGateway) | undefined;
}

// One account check per key and mode for the life of the isolate, so a
// visitor request costs no extra Stripe call. A failed call is not kept.
const verdicts = new Map<string, Promise<string | undefined>>();

function verdictFor(
  gateway: ReadGateway,
  check: { key: string; environment: AppEnvironment },
): Promise<string | undefined> {
  const id = `${check.environment}|${check.key}`;
  const known = verdicts.get(id);
  if (known !== undefined) return known;
  const fresh = checkAccount(gateway, check.environment).then(
    (account) => account.refusal,
  );
  verdicts.set(id, fresh);
  fresh.catch(() => verdicts.delete(id));
  return fresh;
}

export async function createLinkReader({
  offline,
  key,
  env,
  workshop,
  gateway = createRealReader,
}: ReaderSource): Promise<LinkReader | undefined> {
  if (offline) return offlineReader(workshop);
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
  };
}
