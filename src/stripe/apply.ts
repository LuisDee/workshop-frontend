import { WORKSHOP_METADATA_KEY, type ReadTarget } from './desired';
import type { Observed } from './model';
import type { Action } from './model';
import type { ReadGateway, StripeGateway } from './gateway';

export async function observe(
  gateway: ReadGateway,
  desired: ReadTarget,
): Promise<Observed> {
  const { lookupKey } = desired.price;
  const product = await gateway.getProduct(desired.product.id);
  const activePrices =
    product === undefined
      ? []
      : await gateway.listPrices({ product: product.id, active: true });
  const [priceHoldingKey] = await gateway.listPrices({ lookupKey });
  const links = (await gateway.listLinks()).filter(
    (l) => l.metadata[WORKSHOP_METADATA_KEY] === lookupKey,
  );
  const early = desired.earlyBird;
  const coupon =
    early === undefined ? undefined : await gateway.getCoupon(early.couponId);
  const promos = (await gateway.listActivePromoCodes()).filter(
    (p) =>
      p.workshop === lookupKey ||
      p.code.toLowerCase() === early?.code.toLowerCase(),
  );
  return { product, activePrices, priceHoldingKey, links, coupon, promos };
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
  let createdPriceId: string | undefined;
  for (const action of actions) {
    done.push({ action, id: await run(action) });
  }
  return done;

  async function run(action: Action): Promise<string | undefined> {
    switch (action.kind) {
      case 'createProduct':
        return (
          await gateway.createProduct({ id: action.id, name: action.name })
        ).id;
      case 'updateProduct':
        await gateway.updateProduct(action.id, {
          name: action.name,
          active: true,
        });
        return action.id;
      case 'createPrice':
        createdPriceId = (
          await gateway.createPrice({
            productId: action.productId,
            amount: action.amount,
            currency: action.currency,
            lookupKey: action.lookupKey,
            transferLookupKey: action.transferLookupKey,
          })
        ).id;
        return createdPriceId;
      case 'deactivatePrice':
        await gateway.setPriceActive(action.price.id, false);
        return action.price.id;
      case 'createCoupon':
        return (
          await gateway.createCoupon({
            id: action.id,
            amountOff: action.amountOff,
            currency: action.currency,
            redeemBy: action.redeemBy,
          })
        ).id;
      case 'deleteCoupon':
        await gateway.deleteCoupon(action.id);
        return action.id;
      case 'deactivatePromo':
        await gateway.deactivatePromoCode(action.promo.id);
        return action.promo.id;
      case 'createPromo':
        return (
          await gateway.createPromoCode({
            code: action.code,
            couponId: action.couponId,
            expiresAt: action.expiresAt,
            workshop: action.workshop,
          })
        ).id;
      case 'createLink': {
        const priceId = action.priceId ?? createdPriceId;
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
        await gateway.updateLink(action.link.id, { active: false });
        return action.link.id;
    }
  }
}
