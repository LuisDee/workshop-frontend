import { scrubKeys } from '../env/guard';
import type { Workshop } from '../lib/content-schema';
import { formatPrice, priceAt } from '../lib/price';
import { observeSelling } from '../stripe/apply';
import { readTargetFrom, roleOfLink, tierLookupKey } from '../stripe/desired';
import type { ReadGateway } from '../stripe/gateway';
import { checkAccount, guardKey } from '../stripe/guarded';
import type { Tier } from '../stripe/model';
import { canSell, sellingTier } from '../stripe/offer';
import { oldestFirst } from '../stripe/plan';
import type { Offer, Payments } from './types';

export interface RealDeps {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly workshops: readonly Workshop[];
  readonly createGateway: (secretKey: string, apiHost?: string) => ReadGateway;
}

async function lookUp(
  deps: RealDeps,
  slug: string,
  request: Tier | Date,
): Promise<Offer> {
  const workshop = deps.workshops.find((candidate) => candidate.slug === slug);
  if (workshop === undefined) {
    throw new Error(`payments: no workshop "${slug}" in src/content/workshops`);
  }
  const guard = guardKey(deps.env);
  if (!guard.ok) throw new Error(guard.message);
  const gateway = deps.createGateway(guard.key, guard.apiHost);
  const account = await checkAccount(gateway, guard.environment);
  if (account.refusal !== undefined) {
    throw new Error(`payments: ${account.refusal}`);
  }
  const want = readTargetFrom(workshop);
  const { links, activePrices } = await observeSelling(gateway, want);
  const ordered = [...links].sort(oldestFirst);
  const find = (tier: Tier) =>
    ordered.find((l) => roleOfLink(l) === tier && canSell(l));
  const earlyAllowed =
    request instanceof Date && priceAt(workshop, request).tier === 'early';
  const tier =
    request instanceof Date
      ? (sellingTier(ordered, earlyAllowed, workshop.earlyBird?.places) ??
        'standard')
      : request;
  const standby = () => {
    const price = activePrices.find(
      (p) =>
        p.lookupKey === tierLookupKey(want.workshop, 'standard') &&
        p.amount === workshop.price &&
        p.currency === workshop.currency.toLowerCase(),
    );
    return ordered.find(
      (link) =>
        roleOfLink(link) === 'standard' &&
        link.priceId === price?.id &&
        link.termsRequired === workshop.waiverRequired,
    );
  };
  const handover =
    request instanceof Date &&
    workshop.earlyBird &&
    !earlyAllowed &&
    find('early');
  const primary = find(tier) ?? (handover ? standby() : undefined);
  if (primary === undefined) {
    throw new Error(
      `payments: no active ${tier} payment link for ${slug} on ${account.id}; run npm run stripe:sync -- --apply`,
    );
  }
  const checked = (link: typeof primary, tier: Tier) => {
    const printed =
      tier === 'early' ? workshop.earlyBird?.price : workshop.price;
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
  };
  const href = checked(primary, tier);
  if (tier === 'standard' || typeof request === 'string') return { tier, href };
  const standard = find('standard') ?? standby();
  return standard
    ? { tier, href, standard: checked(standard, 'standard') }
    : { tier, href };
}

export function createRealPayments(source: () => Promise<RealDeps>): Payments {
  const read = async (slug: string, request: Tier | Date) => {
    const deps = await source();
    return lookUp(deps, slug, request).catch((error: unknown) => {
      throw new Error(
        scrubKeys(
          error instanceof Error ? error.message : String(error),
          deps.env.STRIPE_SECRET_KEY,
        ),
      );
    });
  };
  return {
    describe: () => ({ mode: 'real' }),
    offer: (workshop, now) => read(workshop.slug, now),
    checkoutUrl: async (slug, tier) => (await read(slug, tier)).href,
    availabilityUrl: (workshopSlug) => `/api/availability/${workshopSlug}`,
  };
}
