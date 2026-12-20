/**
 * @typedef {'idle' | 'closing' | 'running' | 'done' | 'failed' | 'aborted'} Phase
 * @typedef {{ amt: string, act: boolean, key: boolean }} Price
 * @typedef {{ pr: number, act: boolean }} Link
 * @typedef {{
 *   prices?: Record<string, Price>,
 *   links?: Record<string, Link>,
 *   plan?: Record<string, unknown>,
 *   phase: Record<string, Phase>,
 *   keyAccount: string,
 *   crashes: number,
 * }} Vars
 */

/**
 * @template T
 * @param {Record<string, T> | undefined} x
 * @returns {T[]}
 */
const list = (x) => (x === undefined ? [] : Object.values(x));
/** @param {number} n */
const nth = (n) => `#${String(n)}`;

/** @param {Price} p @param {number} n */
const priceText = (p, n) =>
  `price ${nth(n)} ${p.amt === 'good' ? 'right amount' : 'wrong amount'}, ${
    p.act ? 'on sale' : 'archived'
  }${p.key ? ', holds the key' : ''}`;

/** @param {Link} l @param {number} n */
const linkText = (l, n) =>
  `link ${nth(n)} on price ${nth(l.pr)} ${l.act ? 'open' : 'closed'}`;

/** @param {Vars} v */
const stripe = (v) => {
  const ps = list(v.prices).map((p, i) => priceText(p, i + 1));
  const ls = list(v.links).map((l, i) => linkText(l, i + 1));
  return `Stripe has ${ps.length ? ps.join('; ') : 'no prices'}; ${
    ls.length ? ls.join('; ') : 'no links'
  }`;
};

/** @type {Record<Phase, (v: Vars, plan: unknown) => string>} */
const PHASE = {
  idle: (v) =>
    v.crashes > 0 ? 'Run died, waiting to run again' : 'Not run yet',
  closing: () => 'Run is closing links before it reads again',
  running: (_, plan) =>
    list(/** @type {Record<string, unknown> | undefined} */ (plan)).length === 0
      ? 'Run has nothing left to do'
      : 'Run is writing',
  done: () => 'Run finished',
  failed: () => 'Run failed with an error',
  aborted: () => 'Run refused: key is for another account',
};

export const title = 'Stripe sync planner';

/** @param {Vars} v */
const phases = (v) => list(v.phase);

/** @param {Vars} v */
export const state = (v) => {
  const plans = list(
    /** @type {Record<string, unknown> | undefined} */ (v.plan),
  );
  const runs = phases(v).map(
    (p, i) =>
      `${phases(v).length > 1 ? `Run ${String(i + 1)}: ` : ''}${PHASE[p](v, plans[i])}`,
  );
  return `${runs.join('. ')}. ${v.keyAccount === 'other' ? 'Key belongs to another account. ' : ''}${stripe(v)}`;
};

/** @param {Vars} v */
export const group = (v) => phases(v)[0] ?? 'idle';

export const colors = {
  idle: 'blue',
  closing: 'orange',
  running: 'orange',
  done: 'teal',
  failed: 'pink',
  aborted: 'purple',
};

/** @param {Vars} from @param {Vars} to @param {'prices' | 'links'} key */
const changed = (from, to, key) => {
  const a = list(from[key]);
  const b = list(to[key]);
  const i = b.findIndex((x, k) => JSON.stringify(x) !== JSON.stringify(a[k]));
  return i + 1;
};

/** @param {string} action @param {Vars} from @param {Vars} to */
export const step = (action, from, to) => {
  switch (action) {
    case 'Observe':
      return phases(to).includes('aborted')
        ? 'you run sync with a key from another account and it refuses'
        : 'you run sync and it reads Stripe and plans its writes';
    case 'CreatePrice':
      return phases(to).includes('failed')
        ? 'sync tries to create the new price and Stripe refuses, the old price still holds the key'
        : 'sync creates the new price and moves the lookup key to it';
    case 'DeactivateLink':
      return `sync closes link ${nth(changed(from, to, 'links'))}`;
    case 'CreateLink':
      return `sync opens a new link, link ${nth(list(to.links).length)}`;
    case 'DeactivatePrice':
      return `sync archives price ${nth(changed(from, to, 'prices'))}`;
    case 'ReadAgain':
      return 'sync reads Stripe again and plans again';
    case 'SetLimit':
      return `sync changes the limit of link ${nth(changed(from, to, 'links'))}`;
    case 'Crash':
      return 'the run dies before its next write';
    case 'Finish':
      return 'the run reaches the end of its plan';
    default:
      return null;
  }
};
