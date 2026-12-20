import { describe, expect, it } from 'vitest';
import { checkoutCollection } from '../../src/stripe/desired';
import type { Action, Observed, ObservedLink } from '../../src/stripe/model';
import { closingSteps, plan, sameSet } from '../../src/stripe/plan';
import { renderAction } from '../../src/stripe/render';
import { desired } from './stripe-support';

const KEY = 'beginner-heels-2027-01-23';
const CAPACITY = desired.capacity;

const link = (over: Partial<ObservedLink> = {}): ObservedLink => ({
  id: 'plink_a',
  active: true,
  url: 'https://buy.stripe.com/a',
  created: 100,
  priceId: 'price_s',
  lineItemId: 'li_a',
  quantity: 1,
  adjustableQuantityEnabled: false,
  limit: 10,
  count: 0,
  redirectUrl: null,
  inactiveMessage: null,
  allowPromotionCodes: false,
  automaticTax: false,
  termsRequired: true,
  ...checkoutCollection(KEY),
  paymentMethodTypes: ['card'],
  metadata: { workshop: KEY, tier: 'standard' },
  ...over,
});

const update = (id: string, changes: Action extends never ? never : object) =>
  ({ kind: 'updateLink', id, changes }) as Action;
const deactivate = (l: ObservedLink): Action => ({
  kind: 'deactivateLink',
  link: l,
});

const observedWith = (links: ObservedLink[]): Observed => ({
  product: undefined,
  activePrices: [],
  keyHolders: [],
  links,
  coupon: undefined,
  promos: [],
});

const closing = (actions: Action[], links: ObservedLink[]) =>
  closingSteps(actions, observedWith(links), CAPACITY);

describe('sameSet', () => {
  it('is false when Stripe reports no list, even if none is wanted', () => {
    expect(sameSet(null, [])).toBe(false);
  });
  it('needs every wanted method, not just one', () => {
    expect(sameSet(['card', 'cashapp'], ['card', 'link'])).toBe(false);
    expect(sameSet(['cashapp', 'card'], ['card', 'cashapp'])).toBe(true);
  });
});

describe('which steps close or lower places (closingSteps)', () => {
  it('is empty when nothing closes or lowers a link', () => {
    const l = link();
    expect(closing([], [l])).toEqual([]);
    expect(
      closing(
        [
          { kind: 'createProduct', id: 'p', name: 'n' },
          update('plink_a', { limit: 12 }),
        ],
        [l],
      ),
    ).toEqual([]);
  });

  it('stops at the last step that closes, and leaves later raises out', () => {
    const a = link({ id: 'plink_a' });
    const b = link({ id: 'plink_b' });
    const steps = [
      { kind: 'createProduct', id: 'p', name: 'n' } as Action,
      deactivate(a),
      { kind: 'createProduct', id: 'q', name: 'm' } as Action,
      update('plink_b', { limit: 3 }),
      { kind: 'createProduct', id: 'r', name: 'o' } as Action,
      update('plink_b', { limit: 30 }),
    ];
    expect(closing(steps, [a, b])).toEqual(steps.slice(0, 4));
  });

  it('counts the open places of a link with no limit as the whole pool', () => {
    const open = link({ limit: null, count: CAPACITY / 2 + 1 });
    expect(closing([deactivate(open)], [open])).toHaveLength(1);
  });

  it('does not count closing a link that is already off', () => {
    const off = link({ active: false, limit: 10 });
    expect(closing([deactivate(off)], [off])).toEqual([]);
    expect(closing([update('plink_a', { limit: 2 })], [off])).toEqual([]);
  });

  it('judges a lowered limit against the places the link had open', () => {
    const l = link({ limit: 10, count: 4 });
    expect(closing([update('plink_a', { limit: 9 })], [l])).toHaveLength(1);
    expect(closing([update('plink_a', { limit: 10 })], [l])).toEqual([]);
    expect(closing([update('plink_a', { limit: 11 })], [l])).toEqual([]);
  });

  it('judges a link with no limit against the whole pool', () => {
    const l = link({ limit: null, count: CAPACITY / 2 + 1 });
    expect(closing([update('plink_a', { active: true })], [l])).toEqual([]);
    const total = CAPACITY / 2 + 1 + CAPACITY;
    expect(closing([update('plink_a', { limit: total })], [l])).toEqual([]);
    expect(
      closing([update('plink_a', { limit: total - 1 })], [l]),
    ).toHaveLength(1);
  });

  it('counts switching a link off as closing, and switching one on as not', () => {
    const on = link();
    const off = link({ id: 'plink_b', active: false });
    expect(closing([update('plink_a', { active: false })], [on])).toHaveLength(
      1,
    );
    expect(closing([update('plink_b', { active: true })], [off])).toEqual([]);
  });

  it('ignores an update for a link it was not told about', () => {
    expect(closing([update('plink_gone', { limit: 0 })], [link()])).toEqual([]);
  });
});

describe('the order a plan writes link limits in', () => {
  const only = (tier: 'early' | 'standard') => ({
    ...desired,
    tiers: desired.tiers.filter((t) => t.tier === tier),
  });
  const earlyId = 'plink_e';
  const stdId = 'plink_s';
  const spec = (tier: 'early' | 'standard') => {
    const found = desired.tiers.find((t) => t.tier === tier);
    if (found === undefined) throw new Error(`no ${tier} tier in the fixture`);
    return found;
  };
  const settled = (tier: 'early' | 'standard', over: Partial<ObservedLink>) =>
    link({
      redirectUrl: spec(tier).link.redirectUrl,
      inactiveMessage: spec(tier).link.inactiveMessage,
      paymentMethodTypes: [...spec(tier).link.paymentMethodTypes],
      ...over,
    });
  const shifted = (earlyLimit: number, stdLimit: number): Observed => ({
    product: {
      id: desired.product.id,
      name: desired.product.name,
      active: true,
    },
    activePrices: [
      {
        id: 'price_e',
        productId: desired.product.id,
        active: true,
        ...spec('early').price,
      },
      {
        id: 'price_s',
        productId: desired.product.id,
        active: true,
        ...spec('standard').price,
      },
    ],
    keyHolders: [],
    coupon: undefined,
    promos: [],
    links: [
      settled('early', {
        id: earlyId,
        priceId: 'price_e',
        limit: earlyLimit,
        created: 1,
        metadata: { workshop: KEY, tier: 'early' },
      }),
      settled('standard', {
        id: stdId,
        priceId: 'price_s',
        limit: stdLimit,
        created: 2,
      }),
    ],
  });
  const updates = (actions: Action[]) =>
    actions.flatMap((a) => (a.kind === 'updateLink' ? [a] : []));

  it('lowers the link that gives places back before raising the other', () => {
    const actions = plan(desired, shifted(10, CAPACITY - 10));
    const writes = updates(actions);
    expect(writes.map((a) => a.id)).toEqual([stdId, earlyId]);
    expect(writes.map((a) => a.changes.limit)).toEqual([1, CAPACITY - 1]);
  });

  it('keeps both new links when nothing exists yet', () => {
    const base = observedWith([]);
    const actions = plan(desired, {
      ...base,
      product: {
        id: desired.product.id,
        name: desired.product.name,
        active: true,
      },
    });
    expect(actions.filter((a) => a.kind === 'createLink')).toHaveLength(2);
  });

  it('turns off a tier the file no longer lists, whatever places are left', () => {
    const actions = plan(only('early'), shifted(CAPACITY - 1, 1));
    expect(
      actions.some((a) => a.kind === 'deactivateLink' && a.link.id === stdId),
    ).toBe(true);
    const std = plan(only('standard'), shifted(CAPACITY - 1, 1));
    expect(
      std.some((a) => a.kind === 'deactivateLink' && a.link.id === earlyId),
    ).toBe(true);
  });

  it('brings back the oldest switched-off link, not a newer one', () => {
    const base = shifted(CAPACITY - 1, 1);
    const actions = plan(desired, {
      ...base,
      links: [
        ...base.links.filter((l) => l.id === earlyId),
        ...base.links
          .filter((l) => l.id === stdId)
          .flatMap((std) => [
            { ...std, id: 'plink_new', active: false, created: 9 },
            { ...std, id: 'plink_old', active: false, created: 3 },
          ]),
      ],
    });
    const back = updates(actions).filter((a) => a.changes.active === true);
    expect(back.map((a) => a.id)).toEqual(['plink_old']);
    expect(actions.some((a) => a.kind === 'createLink')).toBe(false);
  });
});

describe('the lines a person reads', () => {
  it('names only what an updated product changes', () => {
    expect(
      renderAction({
        kind: 'updateProduct',
        id: 'workshop-x',
        from: 'Same',
        name: 'Same',
        reactivate: true,
      }),
    ).toBe('~ product  workshop-x  active false -> true');
    expect(
      renderAction({
        kind: 'updateProduct',
        id: 'workshop-x',
        from: 'Old',
        name: 'New',
      }),
    ).toBe('~ product  workshop-x  name "Old" -> "New"');
  });

  it('writes a money amount as the code and the number, whatever the symbol', () => {
    const create = (currency: string): Action => ({
      kind: 'createPrice',
      productId: 'p',
      amount: 6500,
      currency,
      lookupKey: 'k',
      transferLookupKey: false,
    });
    expect(renderAction(create('cad'))).toBe(
      '+ price  CAD 65.00  lookup_key=k',
    );
  });
});
