import { tierLookupKey, WORKSHOP_METADATA_KEY } from './desired';
import {
  TIERS,
  type Action,
  type Desired,
  type Observed,
  type ObservedPrice,
} from './model';
import type { ReadGateway, StripeGateway } from './gateway';

export async function observe(
  gateway: ReadGateway,
  desired: Desired,
): Promise<Observed> {
  const { workshop } = desired;
  const product = await gateway.getProduct(desired.product.id);
  const activePrices =
    product === undefined
      ? []
      : await gateway.listPrices({ product: product.id, active: true });
  // Both keys are read whatever is wanted, so a tier that has ended can be retired.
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
  const promos = (await gateway.listActivePromoCodes()).filter(
    (p) => p.workshop === workshop,
  );
  return { product, activePrices, keyHolders, links, promos };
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
          await gateway.createProduct({ id: action.id, name: action.name })
        ).id;
      case 'updateProduct':
        await gateway.updateProduct(action.id, {
          name: action.name,
          active: true,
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
      case 'deactivatePromo':
        await gateway.deactivatePromoCode(action.promo.id);
        return action.promo.id;
      case 'createLink': {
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
        await gateway.updateLink(action.link.id, { active: false });
        return action.link.id;
    }
  }
}
