import { PINNED_ACCOUNTS, checkEnvironment, scrubKeys } from '../env/guard';
import { parseEnvironment } from '../env/parse';
import type { Workshop } from '../lib/content-schema';
import { observe } from '../stripe/apply';
import { buyUrl, desiredFrom } from '../stripe/desired';
import type { ReadGateway } from '../stripe/gateway';
import type { Payments } from './types';

export interface RealDeps {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly workshops: readonly Workshop[];
  readonly createGateway: (secretKey: string, apiHost?: string) => ReadGateway;
}

/** Only the redirect uses the site address, and a read never looks at it. */
const UNUSED_SITE = 'https://unused.invalid';

async function lookUp(deps: RealDeps, slug: string): Promise<string> {
  const workshop = deps.workshops.find((candidate) => candidate.slug === slug);
  if (workshop === undefined) {
    throw new Error(`payments: no workshop "${slug}" in src/content/workshops`);
  }
  const config = parseEnvironment(deps.env);
  const verdict = checkEnvironment({ ...config, offline: false });
  if (!verdict.ok) throw new Error(verdict.message);
  const { stripeSecretKey, environment } = config;
  if (stripeSecretKey === undefined) {
    throw new Error('payments: STRIPE_SECRET_KEY is missing');
  }
  const gateway = deps.createGateway(stripeSecretKey, config.stripeApiHost);
  const account = await gateway.account();
  const pinned = PINNED_ACCOUNTS[environment];
  if (account.id !== pinned) {
    throw new Error(
      `payments: the key belongs to ${account.id}, but ${environment} is pinned to ${String(pinned)}`,
    );
  }
  const want = desiredFrom(workshop, UNUSED_SITE);
  const { links } = await observe(gateway, want);
  const link = links
    .filter((candidate) => candidate.active)
    .sort((a, b) => a.created - b.created)[0];
  if (link === undefined) {
    throw new Error(
      `payments: no active payment link for ${slug} on ${account.id}; run npm run stripe:sync -- --apply`,
    );
  }
  return buyUrl(link.url, want.earlyBird?.code);
}

/** `source` runs on the first call, so offline builds never load the content or read a key. */
export function createRealPayments(source: () => Promise<RealDeps>): Payments {
  return {
    describe: () => ({ mode: 'real' }),
    checkoutUrl: async (slug) => {
      const deps = await source();
      return lookUp(deps, slug).catch((error: unknown) => {
        throw new Error(
          scrubKeys(
            error instanceof Error ? error.message : String(error),
            deps.env.STRIPE_SECRET_KEY,
          ),
        );
      });
    },
    availabilityUrl: (workshopSlug) => `/api/availability/${workshopSlug}`,
  };
}
