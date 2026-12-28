import { roleOfLink } from './desired';
import type { ObservedLink, Tier } from './model';

/** All public links for one workshop, including inactive predecessors. */
export function earlySold(links: readonly ObservedLink[]): number {
  return links
    .filter((link) => roleOfLink(link) === 'early')
    .reduce((sum, link) => sum + link.count, 0);
}

export function canSell(link: ObservedLink): boolean {
  return link.active && link.limit !== null && link.count < link.limit;
}

export function sellingTier(
  links: readonly ObservedLink[],
  earlyAllowed = true,
  cap?: number,
): Tier | undefined {
  if (
    earlyAllowed &&
    (cap === undefined || earlySold(links) < cap) &&
    links.some((link) => roleOfLink(link) === 'early' && canSell(link))
  )
    return 'early';
  return links.some((link) => roleOfLink(link) === 'standard' && canSell(link))
    ? 'standard'
    : undefined;
}
