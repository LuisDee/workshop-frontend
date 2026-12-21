import { isDeepStrictEqual } from 'node:util';
import { checkEnvironment, scrubKeys } from '../env/guard';
import { parseEnvironment } from '../env/parse';
import { apply, observe } from '../stripe/apply';
import { productIdOf } from '../stripe/desired';
import type { ReadGateway, StripeGateway } from '../stripe/gateway';
import type {
  Action,
  Desired,
  ObservedCoupon,
  ObservedLink,
  ObservedPrice,
  ObservedProduct,
  ObservedPromo,
} from '../stripe/model';
import { closingSteps, plan } from '../stripe/plan';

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
  readonly product: {
    readonly id: string;
    readonly name: string;
    readonly active: boolean;
  } | null;
  readonly prices: readonly {
    readonly id: string;
    readonly productId: string;
    readonly lookupKey: string | null;
    readonly currency: string;
    readonly active: boolean;
    readonly amount: number | null;
  }[];
  readonly links: readonly {
    readonly id: string;
    readonly active: boolean;
    readonly limit: number | null;
    readonly count: number;
    readonly priceId: string;
    readonly url: string;
    readonly redirectUrl: string | null;
    readonly inactiveMessage: string | null;
    readonly paymentMethodTypes: readonly string[] | null;
  }[];
  readonly coupon: {
    readonly id: string;
    readonly valid: boolean;
    readonly timesRedeemed: number;
  } | null;
  readonly promos: readonly {
    readonly id: string;
    readonly couponId: string;
    readonly active: boolean;
    readonly timesRedeemed: number;
  }[];
}

const byId = <T extends { id: string }>(a: T, b: T) => a.id.localeCompare(b.id);

export interface SnapshotKey extends Pick<RealIds, 'lookupKey' | 'productId'> {
  readonly couponId: string;
}

/**
 * Promotion codes are kept whatever their coupon: the planner switches off the
 * active codes of every coupon that is not the workshop's own.
 */
export function snapshotReal(
  real: SnapshotKey,
  observed: {
    readonly product: ObservedProduct | undefined;
    readonly prices: readonly ObservedPrice[];
    readonly links: readonly ObservedLink[];
    readonly coupon?: ObservedCoupon | undefined;
    readonly promos?: readonly ObservedPromo[];
  },
): Snapshot {
  const ours = (lookupKey: string | null) =>
    lookupKey === real.lookupKey || lookupKey === `${real.lookupKey}-early`;
  const { coupon } = observed;
  return {
    product:
      observed.product === undefined
        ? null
        : {
            id: observed.product.id,
            name: observed.product.name,
            active: observed.product.active,
          },
    prices: observed.prices
      .filter((p) => p.productId === real.productId || ours(p.lookupKey))
      .map((p) => ({
        id: p.id,
        productId: p.productId,
        lookupKey: p.lookupKey,
        currency: p.currency,
        active: p.active,
        amount: p.amount,
      }))
      .sort(byId),
    links: observed.links
      .filter((l) => l.metadata.workshop === real.lookupKey)
      .map((l) => ({
        id: l.id,
        active: l.active,
        limit: l.limit,
        count: l.count,
        priceId: l.priceId,
        url: l.url,
        redirectUrl: l.redirectUrl,
        inactiveMessage: l.inactiveMessage,
        paymentMethodTypes:
          l.paymentMethodTypes === null ? null : [...l.paymentMethodTypes],
      }))
      .sort(byId),
    coupon:
      coupon?.id !== real.couponId
        ? null
        : {
            id: coupon.id,
            valid: coupon.valid,
            timesRedeemed: coupon.timesRedeemed,
          },
    promos: (observed.promos ?? [])
      .map((p) => ({
        id: p.id,
        couponId: p.couponId,
        active: p.active,
        timesRedeemed: p.timesRedeemed,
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
  const shown = (value: unknown) => JSON.stringify(value ?? 'absent');
  if (!isDeepStrictEqual(before.product, after.product)) {
    differences.push(
      `product ${shown(before.product)} became ${shown(after.product)}`,
    );
  }
  if (!isDeepStrictEqual(before.coupon, after.coupon)) {
    differences.push(
      `coupon ${shown(before.coupon)} became ${shown(after.coupon)}`,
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
      if (!isDeepStrictEqual(a, b)) {
        differences.push(`${kind} ${id} ${shown(a)} became ${shown(b)}`);
      }
    }
  };
  compare('price', before.prices, after.prices);
  compare('link', before.links, after.links);
  compare('promo', before.promos, after.promos);
  return { same: differences.length === 0, differences };
}

/** The real workshop must exist in the sandbox, or "unchanged" proves nothing. */
export function realExists(snapshot: Snapshot) {
  return {
    product: snapshot.product !== null,
    prices: snapshot.prices.length > 0,
    links: snapshot.links.length > 0,
  };
}

/** Reads the real workshop's objects the same way before and after the run. */
export async function readReal(
  reader: Pick<
    ReadGateway,
    | 'getProduct'
    | 'listPrices'
    | 'listLinks'
    | 'getCoupon'
    | 'listActivePromoCodes'
    | 'listPromoCodes'
  >,
  real: SnapshotKey,
): Promise<Snapshot> {
  const prices = new Map<string, ObservedPrice>();
  for (const filter of [
    { lookupKey: real.lookupKey },
    { lookupKey: `${real.lookupKey}-early` },
    { product: real.productId },
  ]) {
    for (const price of await reader.listPrices(filter)) {
      prices.set(price.id, price);
    }
  }
  const coupon = await reader.getCoupon(real.couponId);
  const promos = new Map<string, ObservedPromo>();
  for (const promo of [
    ...(await reader.listActivePromoCodes()),
    ...(coupon === undefined
      ? []
      : await reader.listPromoCodes({ coupon: real.couponId })),
  ]) {
    promos.set(promo.id, promo);
  }
  return snapshotReal(real, {
    product: await reader.getProduct(real.productId),
    prices: [...prices.values()],
    links: await reader.listLinks(),
    coupon,
    promos: [...promos.values()],
  });
}

const ALLOW = Symbol('allow');
const DROP = Symbol('drop');

const ownedCoupon = (id: string, prefix: string): boolean =>
  id.startsWith(`test-${prefix}`);

export interface Refusal {
  readonly action: Action;
  readonly reason: string;
}

export interface Gated {
  readonly allowed: readonly Action[];
  /** Switching off a promotion code of another coupon: the planner does it for every workshop, and the proof must not. */
  readonly dropped: readonly Action[];
  readonly refused: readonly Refusal[];
}

/**
 * The scratch workshop's plan may only write scratch objects. The one write
 * the planner makes outside its workshop, switching off the promotion codes of
 * other coupons, is dropped. Any other write to a real object is refused.
 */
export function scratchOnly(
  actions: readonly Action[],
  prefix: string,
  links: readonly Pick<ObservedLink, 'id' | 'metadata'>[] = [],
): Gated {
  if (!prefix.startsWith(SCRATCH_PREFIX)) {
    throw new Error(`the scratch prefix must start with ${SCRATCH_PREFIX}`);
  }
  const allowed: Action[] = [];
  const dropped: Action[] = [];
  const refused: Refusal[] = [];
  const ok = (value: string | null | undefined) => owned(value, prefix);
  const verdict = (action: Action): typeof ALLOW | typeof DROP | string => {
    switch (action.kind) {
      case 'createProduct':
      case 'updateProduct':
        return ok(action.id) ? ALLOW : `product ${action.id}`;
      case 'createPrice':
        return ok(action.productId) && ok(action.lookupKey)
          ? ALLOW
          : `price ${action.lookupKey} on ${action.productId}`;
      case 'deactivatePrice':
        return ok(action.price.productId) ? ALLOW : `price ${action.price.id}`;
      case 'setPromoActive':
        if (ownedCoupon(action.promo.couponId, prefix)) return ALLOW;
        return action.active ? `promotion code ${action.promo.id}` : DROP;
      case 'createCoupon':
        return ownedCoupon(action.id, prefix) ? ALLOW : `coupon ${action.id}`;
      case 'deleteCoupon':
        return ownedCoupon(action.coupon.id, prefix)
          ? ALLOW
          : `coupon ${action.coupon.id}`;
      case 'createPromo':
        return ownedCoupon(action.couponId, prefix)
          ? ALLOW
          : `promotion code of ${action.couponId}`;
      case 'createLink':
      case 'createTestLink':
        return ok(action.settings.metadata.workshop)
          ? ALLOW
          : 'a link labelled for another workshop';
      case 'updateLink': {
        const link = links.find((l) => l.id === action.id);
        return link !== undefined && ok(link.metadata.workshop)
          ? ALLOW
          : `link ${action.id}`;
      }
      case 'deactivateLink':
        return ok(action.link.metadata.workshop)
          ? ALLOW
          : `link ${action.link.id}`;
    }
  };
  for (const action of actions) {
    const v = verdict(action);
    if (v === ALLOW) allowed.push(action);
    else if (v === DROP) dropped.push(action);
    else refused.push({ action, reason: `${action.kind} touches ${v}` });
  }
  return { allowed, dropped, refused };
}

export interface ScratchSync {
  readonly applied: number;
  readonly dropped: number;
  readonly refused: readonly Refusal[];
}

const MAX_ROUNDS = 10;

/**
 * The sync's own observe, plan and apply for one scratch workshop, with every
 * round passed through scratchOnly. Nothing is applied in a round that holds a
 * refusal. The account-wide Link switch is not part of it.
 */
export async function syncScratch(
  gateway: StripeGateway,
  desired: Desired,
  prefix: string,
): Promise<ScratchSync> {
  let applied = 0;
  let dropped = 0;
  for (let round = 0; round < MAX_ROUNDS; round += 1) {
    const seen = await observe(gateway, desired);
    const gated = scratchOnly(plan(desired, seen), prefix, seen.links);
    if (round === 0) dropped = gated.dropped.length;
    if (gated.refused.length > 0) {
      return { applied, dropped, refused: gated.refused };
    }
    if (gated.allowed.length === 0) return { applied, dropped, refused: [] };
    const closing = closingSteps(gated.allowed, seen, desired.capacity);
    const todo = closing.length > 0 ? closing : gated.allowed;
    await apply(gateway, todo);
    applied += todo.length;
  }
  throw new Error('the scratch sync did not settle');
}

export type ArchiveOp =
  | { readonly kind: 'link'; readonly id: string }
  | { readonly kind: 'price'; readonly id: string }
  | { readonly kind: 'product'; readonly id: string; readonly name: string };

/** What to switch off: every active scratch link, price and product. */
export function archivePlan(
  scope: Objects<
    Pick<ObservedProduct, 'id' | 'name' | 'active'>,
    Pick<ObservedPrice, 'id' | 'productId' | 'lookupKey' | 'active'>,
    Pick<ObservedLink, 'id' | 'metadata' | 'active'>
  >,
): ArchiveOp[] {
  return [
    ...scope.links
      .filter((l) => l.active)
      .map((l) => ({ kind: 'link' as const, id: l.id })),
    ...scope.prices
      .filter((p) => p.active)
      .map((p) => ({ kind: 'price' as const, id: p.id })),
    ...scope.products
      .filter((p) => p.active)
      .map((p) => ({ kind: 'product' as const, id: p.id, name: p.name })),
  ];
}

export interface Archived {
  readonly ops: readonly ArchiveOp[];
  /** Ids of scratch links, prices and products still active after the run. */
  readonly stillActive: readonly string[];
}

/**
 * Archives every scratch object, those of this run and of a crashed earlier
 * one, and reads again to name what is still active.
 */
export async function archiveScratch(
  gateway: StripeGateway,
  prefix: string,
  real: RealIds,
  knownProductIds: readonly string[] = [],
): Promise<Archived> {
  const discover = async () => {
    const links = await gateway.listLinks();
    const candidates = new Set(knownProductIds);
    for (const l of links) {
      const label = l.metadata.workshop;
      if (label?.startsWith(prefix) === true) {
        candidates.add(productIdOf(label));
      }
    }
    const products: ObservedProduct[] = [];
    const prices: ObservedPrice[] = [];
    for (const id of candidates) {
      const product = await gateway.getProduct(id);
      if (product !== undefined) products.push(product);
      prices.push(...(await gateway.listPrices({ product: id })));
    }
    return cleanupScope({ products, prices, links }, prefix, real);
  };
  const ops = archivePlan(await discover());
  for (const op of ops) {
    if (op.kind === 'link') await gateway.updateLink(op.id, { active: false });
    else if (op.kind === 'price') await gateway.setPriceActive(op.id, false);
    else await gateway.updateProduct(op.id, { name: op.name, active: false });
  }
  const left = await discover();
  return {
    ops,
    stillActive: [
      ...left.links.filter((l) => l.active),
      ...left.prices.filter((p) => p.active),
      ...left.products.filter((p) => p.active),
    ].map((o) => o.id),
  };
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
    verdict: isDeepStrictEqual(expected, observed) ? 'PASS' : 'FAIL',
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
