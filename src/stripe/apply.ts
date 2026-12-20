import { closingSteps, plan } from './plan';
import {
  EARLY_ENDED_KEY,
  tierLookupKey,
  WORKSHOP_METADATA_KEY,
  type ReadTarget,
} from './desired';
import {
  TIERS,
  type Action,
  type Desired,
  type Observed,
  type ObservedPrice,
} from './model';
import type { ReadGateway, StripeGateway } from './gateway';

/** The product, prices and links: all the checkout redirect and the places count need. */
export async function observeSelling(
  gateway: Pick<ReadGateway, 'getProduct' | 'listPrices' | 'listLinks'>,
  desired: Pick<ReadTarget, 'product' | 'workshop'>,
) {
  const { workshop } = desired;
  const product = await gateway.getProduct(desired.product.id);
  const activePrices =
    product === undefined
      ? []
      : await gateway.listPrices({ product: product.id, active: true });
  const keyHolders: ObservedPrice[] = [];
  for (const tier of TIERS) {
    const [holder] = await gateway.listPrices({
      lookupKey: tierLookupKey(workshop, tier),
    });
    if (holder !== undefined) keyHolders.push(holder);
  }
  const links = (await gateway.listLinks()).filter(
    (l) => l.metadata[WORKSHOP_METADATA_KEY] === workshop,
  );
  return { product, activePrices, keyHolders, links };
}

export async function observe(
  gateway: ReadGateway,
  desired: ReadTarget,
): Promise<Observed> {
  const selling = await observeSelling(gateway, desired);
  const { couponId } = desired.testBooking;
  const coupon = await gateway.getCoupon(couponId);
  const ofCoupon =
    coupon === undefined
      ? []
      : await gateway.listPromoCodes({ coupon: couponId });
  const promos = new Map(
    [...(await gateway.listActivePromoCodes()), ...ofCoupon].map((p) => [
      p.id,
      p,
    ]),
  );
  return { ...selling, coupon, promos: [...promos.values()] };
}

export interface Done {
  readonly action: Action;
  readonly id: string | undefined;
}

export async function apply(
  gateway: StripeGateway,
  actions: readonly Action[],
): Promise<Done[]> {
  const done: Done[] = [];
  const createdPrices = new Map<string, string>();
  for (const action of actions) {
    done.push({ action, id: await run(action) });
  }
  return done;

  async function run(action: Action): Promise<string | undefined> {
    switch (action.kind) {
      case 'createProduct':
        return (
          await gateway.createProduct({
            id: action.id,
            name: action.name,
            ...(action.generation === undefined
              ? {}
              : { generation: action.generation }),
          })
        ).id;
      case 'updateProduct':
        await gateway.updateProduct(action.id, {
          name: action.name,
          active: true,
          ...(action.generation === undefined
            ? {}
            : { generation: action.generation }),
        });
        return action.id;
      case 'createPrice': {
        const { id } = await gateway.createPrice({
          productId: action.productId,
          amount: action.amount,
          currency: action.currency,
          lookupKey: action.lookupKey,
          transferLookupKey: action.transferLookupKey,
        });
        createdPrices.set(action.lookupKey, id);
        return id;
      }
      case 'deactivatePrice':
        await gateway.setPriceActive(action.price.id, false);
        return action.price.id;
      case 'setPromoActive':
        await gateway.setPromoCodeActive(action.promo.id, action.active);
        return action.promo.id;
      case 'createCoupon':
        return (
          await gateway.createCoupon({
            id: action.id,
            productId: action.productId,
            maxRedemptions: action.maxRedemptions,
          })
        ).id;
      case 'deleteCoupon':
        await gateway.deleteCoupon(action.coupon.id);
        return action.coupon.id;
      case 'createPromo':
        return (
          await gateway.createPromoCode({
            couponId: action.couponId,
            maxRedemptions: action.maxRedemptions,
            expiresAt: action.expiresAt,
          })
        ).id;
      case 'createLink':
      case 'createTestLink': {
        const priceId =
          action.priceId ?? createdPrices.get(action.priceLookupKey);
        if (priceId === undefined) {
          throw new Error('plan error: a link needs a price that was not made');
        }
        return (
          await gateway.createLink({
            ...action.settings,
            priceId,
            limit: action.limit,
          })
        ).id;
      }
      case 'updateLink':
        await gateway.updateLink(action.id, action.changes);
        return action.id;
      case 'deactivateLink':
        await gateway.updateLink(action.link.id, {
          active: false,
          ...(action.retire === undefined
            ? {}
            : { metadata: { [EARLY_ENDED_KEY]: action.retire } }),
        });
        return action.link.id;
    }
  }
}

const MAX_ROUNDS = 10;

/**
 * A link that is closed has a final count, and lowering a link to its count
 * plus a share only uses up open places. So the steps that close or lower run
 * first, then the account is read again and planned again, and the places that
 * the next round raises or creates come from counts that can no longer move.
 * The run ends only when a plan made after its own last write is empty, so a
 * run never leaves what another run's writes made stale.
 */
export class StaleBundle extends Error {
  constructor(
    readonly accountGeneration: string | undefined,
    readonly bundleGeneration: string,
  ) {
    super(
      `stale bundle: this Worker was built from a different workshop file than the one the account was last synced from (account generation ${accountGeneration ?? 'none'}, this Worker ${bundleGeneration}); it wrote nothing more. Deploy again.`,
    );
    this.name = 'StaleBundle';
  }
}

export interface Fence {
  readonly generation: string;
  /** Read only the product, prices and links, so the key needs no coupon or promotion code read. */
  readonly sellingOnly?: boolean;
  readonly restrict: (action: Action) => Action | undefined;
}

export type FencedDone = Done[] & { readonly skipped: number };

export function sync(
  gateway: StripeGateway,
  desired: Desired,
  observed: Observed | undefined,
  fence: Fence,
): Promise<FencedDone>;
export function sync(
  gateway: StripeGateway,
  desired: Desired,
  observed?: Observed,
): Promise<Done[]>;
export async function sync(
  gateway: StripeGateway,
  desired: Desired,
  observed?: Observed,
  fence?: Fence,
): Promise<Done[]> {
  const done: Done[] = [];
  const read = async (): Promise<Observed> => {
    const seen =
      fence?.sellingOnly === true
        ? {
            ...(await observeSelling(gateway, desired)),
            coupon: undefined,
            promos: [],
          }
        : await observe(gateway, desired);
    await fenceCheck();
    return seen;
  };
  // The laptop sync writes the stamp before any other write, so a stamp read
  // after the links is never older than the links the plan was made from.
  const fenceCheck = async (): Promise<void> => {
    if (fence === undefined) return;
    const stamp = (await gateway.getProduct(desired.product.id))?.generation;
    if (stamp !== fence.generation) {
      throw new StaleBundle(stamp, fence.generation);
    }
  };
  let seen = observed ?? (await read());
  if (observed !== undefined) await fenceCheck();
  for (let round = 0; round < MAX_ROUNDS; round += 1) {
    const wanted = plan(desired, seen);
    const actions =
      fence === undefined
        ? wanted
        : wanted.flatMap((a) => fence.restrict(a) ?? []);
    if (actions.length === 0) {
      return fence === undefined
        ? done
        : Object.assign(done, { skipped: wanted.length });
    }
    const closing = closingSteps(actions, seen, desired.capacity);
    done.push(
      ...(await apply(gateway, closing.length > 0 ? closing : actions)),
    );
    seen = await read();
  }
  throw new Error('sync did not settle: the account kept changing');
}
