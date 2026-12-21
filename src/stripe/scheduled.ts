import { scrubKeys, type AppEnvironment } from '../env/guard';
import { parseEnvironment } from '../env/parse';
import type { Workshop } from '../lib/content-schema';
import { sync } from './apply';
import { generationOf } from './generation';
import { clockOnly } from './plan';
import { connectGateway } from './connect';
import { desiredFrom, placesReturnedOn } from './desired';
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
  readonly skipped: number;
}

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
  const failed: string[] = [];
  let skipped = 0;
  for (const workshop of input.workshops) {
    try {
      const generation = await generationOf(workshop, input.siteUrl);
      const desired = {
        ...desiredFrom(workshop, input.siteUrl, input.now),
        ...placesReturnedOn(workshop, input.environment),
        generation,
      };
      const result = await sync(gateway, desired, undefined, {
        generation,
        sellingOnly: true,
        restrict: clockOnly(desired),
      });
      skipped += result.skipped;
    } catch (error) {
      failed.push(
        `${workshop.slug} (${error instanceof Error ? error.message : String(error)})`,
      );
    }
  }
  if (failed.length > 0) {
    throw new Error(`cut-off sync failed for: ${failed.join('; ')}`);
  }
  return {
    writeCalls: gateway.writeCalls - writesBefore,
    workshops: input.workshops.length,
    skipped,
  };
}
