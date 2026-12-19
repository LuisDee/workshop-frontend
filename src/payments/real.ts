import { PINNED_ACCOUNTS, checkEnvironment, scrubKeys } from '../env/guard';
import { parseEnvironment } from '../env/parse';
import type { Workshop } from '../lib/content-schema';
import { formatPrice } from '../lib/price';
import { observe } from '../stripe/apply';
import { readTargetFrom, tierOfLink } from '../stripe/desired';
import type { ReadGateway } from '../stripe/gateway';
import type { Tier } from '../stripe/model';
import type { Payments } from './types';

export interface RealDeps {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly workshops: readonly Workshop[];
  readonly createGateway: (secretKey: string, apiHost?: string) => ReadGateway;
}

async function lookUp(
  deps: RealDeps,
  slug: string,
  tier: Tier,
): Promise<string> {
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
  const want = readTargetFrom(workshop);
  const { links, activePrices } = await observe(gateway, want);
  const link = links
    .filter((candidate) => candidate.active && tierOfLink(candidate) === tier)
    .sort((a, b) => a.created - b.created)[0];
  if (link === undefined) {
    throw new Error(
      `payments: no active ${tier} payment link for ${slug} on ${account.id}; run npm run stripe:sync -- --apply`,
    );
  }
  const printed = tier === 'early' ? workshop.earlyBird?.price : workshop.price;
  const charged = activePrices.find((price) => price.id === link.priceId);
  if (
    printed === undefined ||
    charged?.amount !== printed ||
    charged.currency.toLowerCase() !== workshop.currency.toLowerCase()
  ) {
    const shown = (amount: number | null | undefined, currency: string) =>
      amount == null ? 'no readable price' : formatPrice(amount, currency);
    throw new Error(
      `payments: the ${tier} link for ${slug} charges ${shown(charged?.amount, charged?.currency ?? workshop.currency)}, but the page prints ${shown(printed, workshop.currency)}; run npm run stripe:sync -- --apply`,
    );
  }
  return link.url;
}

export function createRealPayments(source: () => Promise<RealDeps>): Payments {
  return {
    describe: () => ({ mode: 'real' }),
    checkoutUrl: async (slug, tier) => {
      const deps = await source();
      return lookUp(deps, slug, tier).catch((error: unknown) => {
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
