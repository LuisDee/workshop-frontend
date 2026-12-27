import { roleOfLink } from './desired';
import type { ObservedLink } from './model';

/** All public links for one workshop, including inactive predecessors. */
export function earlySold(links: readonly ObservedLink[]): number {
  return links
    .filter((link) => roleOfLink(link) === 'early')
    .reduce((sum, link) => sum + link.count, 0);
}

export function canSell(link: ObservedLink): boolean {
  return link.active && link.limit !== null && link.count < link.limit;
}
