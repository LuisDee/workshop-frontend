import { scrubKeys, type AppEnvironment } from '../env/guard';
import { parseEnvironment } from '../env/parse';
import type { Workshop } from '../lib/content-schema';
import { sync } from './apply';
import { connectGateway } from './connect';
import { desiredFrom } from './desired';
import type { StripeGateway } from './gateway';

export interface CutoffSyncInput {
  readonly key: string | undefined;
  readonly environment: AppEnvironment;
  readonly now: Date;
  readonly workshops: readonly Workshop[];
  readonly siteUrl: string;
  readonly createGateway: (secretKey: string) => StripeGateway;
}

export interface CutoffSyncResult {
  readonly writeCalls: number;
  readonly workshops: number;
}

/**
 * One tick of the clock: the same sync the command line runs with --apply,
 * behind the same environment, key-mode and account-pin guards. Safe to rerun:
 * a tick that finds nothing to change writes nothing.
 */
export function runCutoffSync(
  input: CutoffSyncInput,
): Promise<CutoffSyncResult> {
  const refuse = (error: unknown): never => {
    throw new Error(
      scrubKeys(
        error instanceof Error ? error.message : String(error),
        input.key,
      ),
    );
  };
  return tick(input).catch(refuse);
}

async function tick(input: CutoffSyncInput): Promise<CutoffSyncResult> {
  const config = parseEnvironment({
    APP_ENV: input.environment,
    STRIPE_SECRET_KEY: input.key,
  });
  const { gateway, writesBefore } = await connectGateway(
    config,
    input.createGateway,
  );
  for (const workshop of input.workshops) {
    await sync(gateway, desiredFrom(workshop, input.siteUrl, input.now));
  }
  return {
    writeCalls: gateway.writeCalls - writesBefore,
    workshops: input.workshops.length,
  };
}
