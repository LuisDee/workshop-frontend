import { z } from 'astro/zod';
import { scrubKeys } from '../env/guard';
import { createRealReader } from '../availability/real';
import { WORKSHOP_METADATA_KEY } from '../stripe/desired';
import type { ReadGateway } from '../stripe/gateway';
import { checkAccount, guardKey } from '../stripe/guarded';
import { createRealRecordReader } from '../stripe/real-reader';
import { createD1Ledger, type D1Like } from './d1-ledger';
import { createD1RunLog } from './d1-run-log';
import { runReconcile, type StripeRecordReader } from './reconcile';
import type { Run, RunLog } from './run-log';

export const RECONCILE_CRON = '11,41 * * * *';

export interface ReconcileEnv {
  readonly DB: D1Like;
  readonly STRIPE_SECRET_KEY?: string | undefined;
  readonly APP_ENV?: string | undefined;
  readonly STRIPE_ACCOUNT_ID?: string | undefined;
  readonly STRIPE_API_HOST?: string | undefined;
}

export interface ReconcileOverrides {
  readonly workshopKeys?: readonly string[];
  readonly makeGateway?: (key: string, apiHost?: string) => ReadGateway;
  readonly makeReader?: (key: string, apiHost?: string) => StripeRecordReader;
  readonly log?: (line: Record<string, unknown>) => void;
}

const contentFiles = import.meta.glob('../content/workshops/*.json', {
  eager: true,
  import: 'default',
});

const keyOf = z.object({ stripeLookupKey: z.string().min(1) });

const contentKeys = (): string[] =>
  Object.values(contentFiles).map((file) => keyOf.parse(file).stripeLookupKey);

export async function runReconcileFromEnv(
  env: ReconcileEnv,
  controllerTimeMs: number,
  overrides: ReconcileOverrides = {},
): Promise<Run> {
  const log =
    overrides.log ??
    ((line) => {
      console.log(JSON.stringify(line));
    });
  const observedAt = Math.floor(controllerTimeMs / 1000);
  const runLog: RunLog = createD1RunLog(env.DB);
  const secret = env.STRIPE_SECRET_KEY;

  const couldNotStart = async (
    reason: string,
    calls: number,
  ): Promise<never> => {
    log({ event: 'reconcile', outcome: 'not-started', reason });
    await runLog.append({
      ranAt: observedAt,
      complete: false,
      stripePlaces: 0,
      recordPlaces: 0,
      inserted: 0,
      unhealed: 1,
      stripeCalls: calls,
    });
    throw new Error(`reconcile did not start: ${reason}`);
  };

  const guard = guardKey({
    APP_ENV: env.APP_ENV,
    STRIPE_SECRET_KEY: secret,
    STRIPE_ACCOUNT_ID: env.STRIPE_ACCOUNT_ID,
    STRIPE_API_HOST: env.STRIPE_API_HOST,
  });
  if (!guard.ok) return couldNotStart(scrubKeys(guard.message, secret), 0);

  const keys = overrides.workshopKeys ?? contentKeys();
  const [workshop] = keys;
  if (keys.length !== 1 || workshop === undefined) {
    return couldNotStart(
      `expected one workshop in the content folder, found ${String(keys.length)}`,
      0,
    );
  }

  let calls = 0;
  let linkIds: string[] | undefined;
  let failure = 'unknown';
  try {
    const gateway = (overrides.makeGateway ?? createRealReader)(
      guard.key,
      guard.apiHost,
    );
    calls += 1;
    const account = await checkAccount(gateway, guard.environment);
    if (account.refusal === undefined) {
      calls += 1;
      const links = await gateway.listLinks();
      linkIds = links
        .filter((link) => link.metadata[WORKSHOP_METADATA_KEY] === workshop)
        .map((link) => link.id);
    } else {
      failure = account.refusal;
    }
  } catch (error) {
    failure = error instanceof Error ? error.message : String(error);
  }
  if (linkIds === undefined) {
    return couldNotStart(scrubKeys(failure, secret), calls);
  }

  const reader = (overrides.makeReader ?? createRealRecordReader)(
    guard.key,
    guard.apiHost,
  );
  return runReconcile({
    reader,
    ledger: createD1Ledger(env.DB),
    runLog,
    scope: { linkIds, workshop },
    observedAt,
    baseCalls: calls,
    log,
  });
}
