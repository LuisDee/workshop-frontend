import { WORKSHOP_METADATA_KEY } from './desired';
import type { ReadGateway, StripeGateway } from './gateway';

export const OUR_PRODUCT_PREFIX = 'workshop-';

export type Stray =
  | { readonly kind: 'product'; readonly id: string }
  | { readonly kind: 'price'; readonly id: string }
  | { readonly kind: 'link'; readonly id: string }
  | { readonly kind: 'promo'; readonly id: string }
  | { readonly kind: 'coupon'; readonly id: string };

const isOurProduct = (id: string) => id.startsWith(OUR_PRODUCT_PREFIX);

/** Every active object our sync did not make, in the order it is archived. Coupons are listed, never archived. */
export async function findStrays(gateway: ReadGateway): Promise<Stray[]> {
  const [products, prices, links, promos, coupons] = await Promise.all([
    gateway.listProducts(),
    gateway.listPrices({ active: true }),
    gateway.listLinks(),
    gateway.listActivePromoCodes(),
    gateway.listCoupons(),
  ]);
  const ourCoupons = new Set(
    promos.filter((p) => p.workshop !== null).map((p) => p.couponId),
  );
  return [
    ...promos
      .filter((p) => p.active && p.workshop === null)
      .map((p) => ({ kind: 'promo' as const, id: p.id })),
    ...links
      .filter((l) => l.active && !(WORKSHOP_METADATA_KEY in l.metadata))
      .map((l) => ({ kind: 'link' as const, id: l.id })),
    ...prices
      .filter((p) => p.active && !isOurProduct(p.productId))
      .map((p) => ({ kind: 'price' as const, id: p.id })),
    ...products
      .filter((p) => p.active && !isOurProduct(p.id))
      .map((p) => ({ kind: 'product' as const, id: p.id })),
    ...coupons
      .filter((c) => !ourCoupons.has(c.id))
      .map((c) => ({ kind: 'coupon' as const, id: c.id })),
  ];
}

const label = (kind: Stray['kind']) =>
  kind === 'promo' ? 'promotion code' : kind === 'link' ? 'payment link' : kind;

/** Archives each stray and prints one line per object, ids only. Never deletes. */
export async function archiveStrays(
  gateway: StripeGateway,
  out: (line: string) => void,
): Promise<number> {
  let archived = 0;
  for (const stray of await findStrays(gateway)) {
    const name = `stray ${label(stray.kind)} ${stray.id}`;
    switch (stray.kind) {
      case 'promo':
        await gateway.deactivatePromoCode(stray.id);
        break;
      case 'link':
        await gateway.updateLink(stray.id, { active: false });
        break;
      case 'price':
        await gateway.setPriceActive(stray.id, false);
        break;
      case 'product':
        await gateway.setProductActive(stray.id, false);
        break;
      case 'coupon':
        out(`${name} left in place (Stripe cannot archive a coupon)`);
        continue;
    }
    archived += 1;
    out(`${name} archived`);
  }
  out(`strays archived: ${String(archived)}`);
  return archived;
}
