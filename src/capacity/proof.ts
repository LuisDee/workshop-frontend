import { checkEnvironment, scrubKeys } from '../env/guard';
import { parseEnvironment } from '../env/parse';
import { productIdOf } from '../stripe/desired';
import type {
  ObservedLink,
  ObservedPrice,
  ObservedProduct,
} from '../stripe/model';

export const SCRATCH_PREFIX = 'capacity-proof-';

const PRODUCT_PREFIX = productIdOf('');

export type WorkshopFile = Readonly<Record<string, unknown>>;

export function scratchWorkshop(
  base: WorkshopFile,
  runId: string,
  capacity: number,
): Record<string, unknown> {
  if (!/^[a-z0-9]+$/.test(runId)) {
    throw new Error('the run id must be lowercase letters and digits');
  }
  if (!Number.isInteger(capacity) || capacity < 1) {
    throw new Error('the capacity must be a whole number of 1 or more');
  }
  const name = `${SCRATCH_PREFIX}${runId}`;
  const rest = Object.fromEntries(
    Object.entries(base).filter(([name]) => name !== 'earlyBird'),
  );
  const testBooking = rest.testBooking;
  return {
    ...rest,
    slug: name,
    title: `${SCRATCH_PREFIX}${runId} capacity proof`,
    stripeLookupKey: name,
    capacity,
    status: 'draft',
    testBooking: {
      ...(typeof testBooking === 'object' && testBooking !== null
        ? testBooking
        : {}),
      enabled: false,
    },
  };
}

export type KeyVerdict =
  | { readonly ok: true; readonly environment: string }
  | { readonly ok: false; readonly message: string };

export function refuseKey(
  env: Readonly<Record<string, string | undefined>>,
): KeyVerdict {
  const key = env.STRIPE_SECRET_KEY;
  const refuse = (message: string): KeyVerdict => ({
    ok: false,
    message: scrubKeys(message, key),
  });
  if (key === undefined || key === '') {
    return refuse('STRIPE_SECRET_KEY is missing');
  }
  if (key.includes('_live_')) {
    return refuse('the capacity proof never runs with a live key');
  }
  let config;
  try {
    config = parseEnvironment(env);
  } catch (error) {
    return refuse(error instanceof Error ? error.message : String(error));
  }
  if (config.environment === 'production') {
    return refuse('the capacity proof never runs when APP_ENV is production');
  }
  const verdict = checkEnvironment({ ...config, offline: true });
  if (!verdict.ok) return refuse(verdict.message);
  return { ok: true, environment: config.environment };
}

export interface Objects<
  P extends Pick<ObservedProduct, 'id'> = Pick<ObservedProduct, 'id'>,
  R extends Pick<ObservedPrice, 'id' | 'productId' | 'lookupKey'> = Pick<
    ObservedPrice,
    'id' | 'productId' | 'lookupKey'
  >,
  L extends Pick<ObservedLink, 'id' | 'metadata'> = Pick<
    ObservedLink,
    'id' | 'metadata'
  >,
> {
  readonly products: readonly P[];
  readonly prices: readonly R[];
  readonly links: readonly L[];
}

export interface RealIds {
  readonly slug: string;
  readonly lookupKey: string;
  readonly productId: string;
  readonly priceIds: readonly string[];
  readonly linkIds: readonly string[];
}

const owned = (value: string | null | undefined, prefix: string): boolean =>
  value !== null &&
  value !== undefined &&
  (value.startsWith(prefix) || value.startsWith(`${PRODUCT_PREFIX}${prefix}`));

export function cleanupScope<
  P extends Pick<ObservedProduct, 'id'>,
  R extends Pick<ObservedPrice, 'id' | 'productId' | 'lookupKey'>,
  L extends Pick<ObservedLink, 'id' | 'metadata'>,
>(objects: Objects<P, R, L>, prefix: string, real: RealIds): Objects<P, R, L> {
  if (!prefix.startsWith(SCRATCH_PREFIX)) {
    throw new Error(`the cleanup prefix must start with ${SCRATCH_PREFIX}`);
  }
  if (owned(real.slug, prefix) || owned(real.lookupKey, prefix)) {
    throw new Error('the real workshop carries the scratch prefix');
  }
  const products = objects.products.filter((p) => owned(p.id, prefix));
  const prices = objects.prices.filter(
    (p) => owned(p.lookupKey, prefix) || owned(p.productId, prefix),
  );
  const links = objects.links.filter((l) => owned(l.metadata.workshop, prefix));
  const real_ = new Set([real.productId, ...real.priceIds, ...real.linkIds]);
  const touched = [...products, ...prices, ...links].find((o) =>
    real_.has(o.id),
  );
  if (touched !== undefined) {
    throw new Error(`the cleanup scope holds a real object, ${touched.id}`);
  }
  return { products, prices, links };
}

export interface Snapshot {
  readonly product: { readonly id: string; readonly active: boolean } | null;
  readonly prices: readonly {
    readonly id: string;
    readonly active: boolean;
    readonly amount: number | null;
  }[];
  readonly links: readonly {
    readonly id: string;
    readonly active: boolean;
    readonly limit: number | null;
    readonly count: number;
  }[];
}

const byId = <T extends { id: string }>(a: T, b: T) => a.id.localeCompare(b.id);

export function snapshotReal(
  real: Pick<RealIds, 'lookupKey' | 'productId'>,
  observed: {
    readonly product: ObservedProduct | undefined;
    readonly prices: readonly ObservedPrice[];
    readonly links: readonly ObservedLink[];
  },
): Snapshot {
  const ours = (lookupKey: string | null) =>
    lookupKey === real.lookupKey || lookupKey === `${real.lookupKey}-early`;
  return {
    product:
      observed.product === undefined
        ? null
        : { id: observed.product.id, active: observed.product.active },
    prices: observed.prices
      .filter((p) => p.productId === real.productId || ours(p.lookupKey))
      .map((p) => ({ id: p.id, active: p.active, amount: p.amount }))
      .sort(byId),
    links: observed.links
      .filter((l) => l.metadata.workshop === real.lookupKey)
      .map((l) => ({
        id: l.id,
        active: l.active,
        limit: l.limit,
        count: l.count,
      }))
      .sort(byId),
  };
}

export const canonical = (snapshot: Snapshot): string =>
  JSON.stringify(snapshot);

export interface Comparison {
  readonly same: boolean;
  readonly differences: readonly string[];
}

export function sameSnapshot(before: Snapshot, after: Snapshot): Comparison {
  const differences: string[] = [];
  if (JSON.stringify(before.product) !== JSON.stringify(after.product)) {
    differences.push(
      `product ${JSON.stringify(before.product)} became ${JSON.stringify(after.product)}`,
    );
  }
  const compare = <T extends { id: string }>(
    kind: string,
    was: readonly T[],
    now: readonly T[],
  ) => {
    const ids = new Set([...was, ...now].map((o) => o.id));
    for (const id of [...ids].sort()) {
      const a = was.find((o) => o.id === id);
      const b = now.find((o) => o.id === id);
      if (JSON.stringify(a) !== JSON.stringify(b)) {
        differences.push(
          `${kind} ${id} ${JSON.stringify(a ?? 'absent')} became ${JSON.stringify(b ?? 'absent')}`,
        );
      }
    }
  };
  compare('price', before.prices, after.prices);
  compare('link', before.links, after.links);
  return { same: differences.length === 0, differences };
}

export type Verdict = 'PASS' | 'FAIL';

export interface Step {
  readonly id: string;
  readonly expected: unknown;
  readonly observed: unknown;
  readonly verdict: Verdict;
  readonly detail: string;
}

export function step(
  id: string,
  expected: unknown,
  observed: unknown,
  detail = '',
): Step {
  return {
    detail,
    id,
    expected,
    observed,
    verdict:
      JSON.stringify(expected) === JSON.stringify(observed) ? 'PASS' : 'FAIL',
  };
}

export const REQUIRED_STEPS = [
  'key',
  'real-before',
  'scratch-sync',
  'buys',
  'places-sold-out',
  'page-sold-out',
  'third-checkout',
  'cleanup',
  'real-after',
] as const;

export function verdictOf(steps: readonly Step[]): Verdict {
  const ran = new Set(steps.map((s) => s.id));
  if (REQUIRED_STEPS.some((id) => !ran.has(id))) return 'FAIL';
  return steps.every((s) => s.verdict === 'PASS') ? 'PASS' : 'FAIL';
}
