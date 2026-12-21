import { WORKSHOP_METADATA_KEY } from './desired';
import type { ReadGateway, StripeGateway } from './gateway';

export const OUR_PRODUCT_PREFIX = 'workshop-';

export type StrayKind = 'product' | 'price' | 'link' | 'promo' | 'coupon';

export interface Stray {
  readonly kind: StrayKind;
  readonly id: string;
}

export interface Strays {
  /** Active copies of our products by name, their prices, and the links that use only those prices. */
  readonly archive: readonly Stray[];
  /** Everything else active that our sync did not make. Never written. */
  readonly leftAlone: readonly Stray[];
}

const isOurProduct = (id: string) => id.startsWith(OUR_PRODUCT_PREFIX);

const sameName = (name: string) => name.toLowerCase().replace(/\s+/g, '');

/**
 * Sorts every active object our sync did not make into "a copy of ours" and
 * "someone else's". A copy is an active product whose name equals one of
 * ourNames ignoring case and spaces; its prices, and a link only when every
 * line item is one of those prices, go with it. Promotion codes and coupons
 * are never copies.
 */
export async function findStrays(
  gateway: ReadGateway,
  ourNames: readonly string[],
): Promise<Strays> {
  const [products, prices, links, promos, coupons] = await Promise.all([
    gateway.listProducts(),
    gateway.listPrices({ active: true }),
    gateway.listLinks(),
    gateway.listActivePromoCodes(),
    gateway.listCoupons(),
  ]);
  const names = new Set(ourNames.map(sameName));
  const copies = products.filter(
    (p) => p.active && !isOurProduct(p.id) && names.has(sameName(p.name)),
  );
  const copyIds = new Set(copies.map((p) => p.id));
  const activePrices = prices.filter(
    (p) => p.active && !isOurProduct(p.productId),
  );
  const copyPrices = activePrices.filter((p) => copyIds.has(p.productId));
  const strayLinks = links.filter(
    (l) => l.active && !(WORKSHOP_METADATA_KEY in l.metadata),
  );
  const pricesOf = (l: (typeof links)[number]) => [
    l.priceId,
    ...(l.otherPriceIds ?? []),
  ];
  const activeLinks = links.filter((l) => l.active);
  const strayLinkIds = new Set(strayLinks.map((l) => l.id));
  // A price goes only if no link that stays uses it; a link goes only if every
  // price it uses goes. Dropping a price can keep a link, which keeps more.
  const archivePriceIds = new Set(copyPrices.map((p) => p.id));
  for (let changed = true; changed;) {
    changed = false;
    for (const l of activeLinks) {
      const goes =
        strayLinkIds.has(l.id) &&
        pricesOf(l).every((id) => archivePriceIds.has(id));
      if (goes) continue;
      for (const id of pricesOf(l))
        changed = archivePriceIds.delete(id) || changed;
    }
  }
  const archivePrices = copyPrices.filter((p) => archivePriceIds.has(p.id));
  const copyLinks = strayLinks.filter((l) =>
    pricesOf(l).every((id) => archivePriceIds.has(id)),
  );
  const keptProductIds = new Set(
    copyPrices
      .filter((p) => !archivePriceIds.has(p.id))
      .map((p) => p.productId),
  );
  const archive: Stray[] = [
    ...copyLinks.map((l) => ({ kind: 'link' as const, id: l.id })),
    ...archivePrices.map((p) => ({ kind: 'price' as const, id: p.id })),
    ...copies
      .filter((p) => !keptProductIds.has(p.id))
      .map((p) => ({ kind: 'product' as const, id: p.id })),
  ];
  const archiveIds = new Set(archive.map((s) => s.id));
  const ourCoupons = new Set(
    promos.filter((p) => p.workshop !== null).map((p) => p.couponId),
  );
  const leftAlone: Stray[] = [
    ...products
      .filter((p) => p.active && !isOurProduct(p.id))
      .map((p) => ({ kind: 'product' as const, id: p.id })),
    ...activePrices.map((p) => ({ kind: 'price' as const, id: p.id })),
    ...strayLinks.map((l) => ({ kind: 'link' as const, id: l.id })),
    ...promos
      .filter((p) => p.active && p.workshop === null)
      .map((p) => ({ kind: 'promo' as const, id: p.id })),
    ...coupons
      .filter((c) => !ourCoupons.has(c.id))
      .map((c) => ({ kind: 'coupon' as const, id: c.id })),
  ].filter((s) => !archiveIds.has(s.id));
  return { archive, leftAlone };
}

/**
 * Prints what it will archive as one block, then archives it (only when
 * apply is true), then prints what it left alone. Never deletes, never
 * touches a promotion code or coupon.
 */
export async function reportStrays(
  gateway: StripeGateway,
  { archive, leftAlone }: Strays,
  out: (line: string) => void,
  apply = true,
): Promise<number> {
  for (const stray of archive) out(`will archive: ${stray.id} ${stray.kind}`);
  if (apply) {
    for (const stray of archive) {
      if (stray.kind === 'link') {
        await gateway.updateLink(stray.id, { active: false });
      } else if (stray.kind === 'price') {
        await gateway.setPriceActive(stray.id, false);
      } else {
        await gateway.setProductActive(stray.id, false);
      }
      out(`archived: ${stray.id} ${stray.kind}`);
    }
  }
  for (const stray of leftAlone) out(`left alone: ${stray.id} ${stray.kind}`);
  out(
    apply
      ? `strays archived: ${String(archive.length)}`
      : `strays to archive: ${String(archive.length)}`,
  );
  return archive.length;
}

export async function archiveStrays(
  gateway: StripeGateway,
  ourNames: readonly string[],
  out: (line: string) => void,
  apply = true,
): Promise<number> {
  return reportStrays(gateway, await findStrays(gateway, ourNames), out, apply);
}
