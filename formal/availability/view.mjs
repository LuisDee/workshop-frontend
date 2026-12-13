/**
 * @typedef {{ e: number, s: number }} PerTier
 * @typedef {{ kind: string, fetchedAt: number, readAt: number, total: number, limit: number }} Read
 * @typedef {{
 *   t: number,
 *   sold: PerTier,
 *   lim: PerTier,
 *   act: { e: boolean, s: boolean },
 *   cdn: { valid: boolean, readAt: number },
 *   read: Read,
 *   built: number,
 *   seen: number,
 *   click: { done: boolean, B: number, V: number, fresh: boolean, charge: number },
 *   capFile: number,
 *   capStripe: number,
 *   capDep: number,
 * }} Vars
 */

const SECONDS = 15;
const NO_BUILD = 99;
const NAME = /** @type {const} */ ({ e: 'early-bird', s: 'standard' });
const PRICE = /** @type {const} */ ({ e: 1, s: 2 });

/** @param {number} n */
const at = (n) => `${String(n * SECONDS)} s`;

/** @param {Vars} v @param {'e' | 's'} x */
const link = (v, x) =>
  `${NAME[x]} link ${v.act[x] ? 'open' : 'closed'} (${String(v.sold[x])} sold)`;

/** @param {Vars} v */
const line = (v) => {
  const r = v.read;
  if (r.kind === 'none') return 'no answer fetched yet';
  if (r.kind === 'unknown') return 'last fetch failed';
  return `answer from ${at(r.readAt)} says ${String(r.total)} of ${String(r.limit)} sold, fetched at ${at(r.fetchedAt)}`;
};

export const title = 'Availability line and price on the workshop page';

/** @param {Vars} v */
export const state = (v) => {
  if (v.click.done) {
    return `Visit over, the buyer was charged ${String(v.click.charge)} of a possible ${String(PRICE.s)} units`;
  }
  const raised =
    v.capStripe !== v.capDep
      ? ` Stripe sells ${String(v.capStripe)} places, the deployed page counts ${String(v.capDep)}.`
      : '';
  const page =
    v.seen === NO_BUILD
      ? 'Visitor has not loaded the page.'
      : `Visitor read the page built at ${at(v.seen)}.`;
  return `At ${at(v.t)}. ${link(v, 'e')}; ${link(v, 's')}. Page built at ${at(v.built)}. ${page} Client: ${line(v)}.${raised}`;
};

/** @param {Vars} v */
export const group = (v) => (v.click.done ? 'visit' : 'page');

export const colors = { page: 'blue', visit: 'teal' };

/** @param {string} action @param {Vars} from @param {Vars} to */
export const step = (action, from, to) => {
  switch (action) {
    case 'Tick':
      return `${String(SECONDS)} seconds pass`;
    case 'Sync':
      return to.act.e !== from.act.e || to.act.s !== from.act.s
        ? 'the sync job runs and opens or closes a link'
        : 'the sync job runs and re-sets the link limits';
    case 'OpenSession':
      return 'a buyer opens a checkout';
    case 'Pay':
      return to.sold.e + to.sold.s > from.sold.e + from.sold.s
        ? 'a buyer pays and takes a place'
        : 'a buyer presses pay on a closed link and is refused';
    case 'FetchCached':
      return 'the page asks for places and the cache answers';
    case 'FetchFresh':
      return 'the page asks for places and the endpoint reads Stripe';
    case 'FetchFails':
      return 'the page asks for places and the read fails';
    case 'FetchMalformed':
      return 'the page asks for places and Stripe sends a count that is not a number';
    case 'EditCapacity':
      return 'the owner edits the capacity in the workshop file';
    case 'Build':
      return 'a new build of the page is deployed';
    case 'Load':
      return 'the visitor reads the page or a search result of it';
    case 'ClickLoaded':
      return 'the visitor presses the buy link on the page they loaded';
    case 'ClickFresh':
      return 'the visitor presses the buy link on the page deployed now';
    default:
      return null;
  }
};
