import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import type * as ApplyModule from '../../src/stripe/apply';
import type * as CliModule from '../../src/stripe/cli';
import type * as DesiredModule from '../../src/stripe/desired';
import type * as FakeModule from '../../src/stripe/fake';
import type { ObservedLink } from '../../src/stripe/model';
import type * as PlanModule from '../../src/stripe/plan';
import { workshopInput, workshopWith } from '../../tests/unit/stripe-support';

type Property = 'P1' | 'P2a' | 'P2b' | 'P3' | 'P4' | 'P5';
type TierName = 'early' | 'standard';

interface PriceSlot {
  readonly tier: TierName;
  readonly amount: 'good' | 'bad';
  readonly active: boolean;
  readonly key: boolean;
}
interface LinkSlot {
  readonly tier: TierName;
  readonly price: 0 | 1;
  readonly active: boolean;
  readonly count: number;
  readonly limit: number;
}
export interface Start {
  readonly prices: readonly [PriceSlot | null, PriceSlot | null];
  readonly links: readonly [LinkSlot | null, LinkSlot | null];
}

interface Violation {
  readonly property: Property;
  readonly size: number;
  readonly text: string;
}

const here = path.dirname(fileURLToPath(import.meta.url));
const sourceDir = process.env.SYNC_SRC ?? path.resolve(here, '../../src');
const load = <T>(file: string): Promise<T> =>
  import(/* @vite-ignore */ path.join(sourceDir, file)) as Promise<T>;

const [planModule, applyModule, desiredModule, fakeModule, cliModule] =
  await Promise.all([
    load<typeof PlanModule>('stripe/plan.ts'),
    load<typeof ApplyModule>('stripe/apply.ts'),
    load<typeof DesiredModule>('stripe/desired.ts'),
    load<typeof FakeModule>('stripe/fake.ts'),
    load<typeof CliModule>('stripe/cli.ts'),
  ]);
const { plan } = planModule;
const { apply, observe } = applyModule;
const { FakeStripe } = fakeModule;

const CAPACITY = 3;
const SITE = 'https://workshop.example';
const BEFORE_CUTOFF = new Date('2026-12-20T12:00:00Z');
const AFTER_CUTOFF = new Date('2027-01-05T12:00:00Z');
const testBookingOf = (enabled: boolean) => ({ enabled, limit: 10 });
const wantsFor = (enabled: boolean, places?: number) => {
  const workshop = workshopWith({
    capacity: CAPACITY,
    earlyBird: { ...workshopInput.earlyBird, places },
    testBooking: testBookingOf(enabled),
  });
  return {
    before: desiredModule.desiredFrom(workshop, SITE, BEFORE_CUTOFF),
    after: desiredModule.desiredFrom(workshop, SITE, AFTER_CUTOFF),
  } as const;
};
type Clock = 'before' | 'after';
let testBookingOn = false;
let wants = wantsFor(testBookingOn);
const full = wants.before;
const PRODUCT = full.product.id;
const specOf = (tier: TierName) => {
  const spec = full.tiers.find((t) => t.tier === tier);
  if (spec === undefined) throw new Error(`no ${tier} tier`);
  return spec;
};
const keyOf = (tier: TierName) => specOf(tier).price.lookupKey;
const amountOf = (tier: TierName) => specOf(tier).price.amount;

const priceId = (slot: number) => `price_p${String(slot + 1)}`;
const linkId = (slot: number) => `plink_l${String(slot + 1)}`;

const LINK_STATES = [
  { active: true, count: 0, limit: 3 },
  { active: false, count: 1, limit: 1 },
  { active: true, count: 1, limit: 3 },
  { active: false, count: 0, limit: 2 },
] as const;

const PRICE_STATES = [
  { amount: 'good', active: true, key: true },
  { amount: 'good', active: true, key: false },
  { amount: 'good', active: false, key: true },
  { amount: 'bad', active: true, key: true },
  { amount: 'bad', active: false, key: false },
] as const;

function* starts(): Generator<Start> {
  const priceOptions: (PriceSlot | null)[] = [null];
  for (const tier of ['early', 'standard'] as const) {
    for (const state of PRICE_STATES) priceOptions.push({ tier, ...state });
  }
  const rank = (slot: PriceSlot | null) => priceOptions.indexOf(slot);
  for (const p1 of priceOptions) {
    for (const p2 of priceOptions) {
      if (rank(p2) < rank(p1)) continue;
      if (p1?.key === true && p2?.key === true && p1.tier === p2.tier) continue;
      const prices = [p1, p2] as const;
      const present = ([0, 1] as const).filter((i) => prices[i] !== null);
      const linkOptions: (LinkSlot | null)[] = [null];
      for (const tier of ['early', 'standard'] as const) {
        for (const price of present) {
          for (const state of LINK_STATES) {
            linkOptions.push({ tier, price, ...state });
          }
        }
      }
      for (const l1 of linkOptions) {
        for (const l2 of linkOptions) yield { prices, links: [l1, l2] };
      }
    }
  }
}

function startSize(start: Start): number {
  const prices = start.prices.filter((p) => p !== null).length;
  const links = start.links.filter((l) => l !== null);
  return prices + links.length + links.filter((l) => l.count > 0).length;
}

function describeStart(start: Start): string {
  const prices = start.prices.map((slot, i) =>
    slot === null
      ? undefined
      : `price ${priceId(i)} (${slot.tier} tier, ${slot.amount === 'good' ? 'the file amount' : 'another amount'}, ${slot.active ? 'active' : 'archived'}${slot.key ? ', holds its lookup key' : ''})`,
  );
  const links = start.links.map((slot, i) =>
    slot === null
      ? undefined
      : `link ${linkId(i)}${i === 0 ? ' (older)' : ' (newer)'} ${slot.tier} on ${priceId(slot.price)} (${slot.active ? 'active' : 'inactive'}, ${String(slot.count)} sold, limit ${String(slot.limit)})`,
  );
  const all = [...prices, ...links].filter((x) => x !== undefined);
  return all.length === 0 ? 'an account with only the product' : all.join('; ');
}

const isTest = (link: ObservedLink) =>
  desiredModule.roleOfLink(link) === 'test';

/** The test link never counts toward the pool, and the model has no tier for it. */
const tierOfLink = (link: ObservedLink): TierName => {
  const role = desiredModule.roleOfLink(link);
  if (role === 'test') throw new Error('the model has no test link');
  return role;
};

interface Snapshot {
  readonly links: Map<string, string>;
  readonly stranded: Set<string>;
  readonly commit: number;
}

type Watched = InstanceType<typeof FakeStripe> & {
  readonly writes: string[];
  readonly found: { property: Property; text: string }[];
};

function watchedGateway() {
  class Watching extends FakeStripe {
    readonly writes: string[] = [];
    readonly found: { property: Property; text: string }[] = [];

    private commit(): number {
      let total = 0;
      for (const link of this.state.links.values()) {
        if (isTest(link)) continue;
        total += link.active
          ? Math.max(link.limit ?? Number.MAX_SAFE_INTEGER, link.count)
          : link.count;
      }
      return total;
    }

    private active(): Snapshot {
      const links = new Map(
        [...this.state.links.values()]
          .filter((l) => l.active && !isTest(l))
          .map((l) => [l.id, l.priceId]),
      );
      const stranded = new Set(
        [...links]
          .filter(([, p]) => this.state.prices.get(p)?.active !== true)
          .map(([id]) => id),
      );
      return { links, stranded, commit: this.commit() };
    }

    private afterWrite(label: string, before: Snapshot) {
      this.writes.push(label);
      const now = this.active();
      const price = (id: string) => this.state.prices.get(id);
      for (const id of now.stranded) {
        if (!before.stranded.has(id)) {
          this.found.push({
            property: 'P2b',
            text: `after write "${label}", link ${id} is active on an archived price`,
          });
        }
      }
      for (const [id, p] of now.links) {
        const link = this.state.links.get(id);
        if (link === undefined || before.links.has(id)) continue;
        const tier = tierOfLink(link);
        const target = price(p);
        const onFilesPrice =
          target?.active === true &&
          target.lookupKey === keyOf(tier) &&
          target.amount === amountOf(tier);
        if (!onFilesPrice) continue;
        const other = [...now.links].find(
          ([otherId, q]) =>
            otherId !== id &&
            q !== p &&
            (() => {
              const o = this.state.links.get(otherId);
              return o !== undefined && tierOfLink(o) === tier;
            })(),
        );
        if (other !== undefined) {
          this.found.push({
            property: 'P2a',
            text: `after write "${label}", ${tier} link ${id} on the file's price is active while ${tier} link ${other[0]} on ${other[1]} is still active`,
          });
        }
      }
      if (now.commit > CAPACITY && now.commit > before.commit) {
        this.found.push({
          property: 'P4',
          text: `after write "${label}", the places that can still be sold went from ${String(before.commit)} to ${String(now.commit)}, over the pool of ${String(CAPACITY)}`,
        });
      }
    }

    override async createProduct(input: { id: string; name: string }) {
      const before = this.active();
      const result = await super.createProduct(input);
      this.afterWrite('createProduct', before);
      return result;
    }

    override async updateProduct(
      id: string,
      input: { name: string; active: boolean },
    ) {
      const before = this.active();
      await super.updateProduct(id, input);
      this.afterWrite('updateProduct', before);
    }

    override async createPrice(
      input: Parameters<InstanceType<typeof FakeStripe>['createPrice']>[0],
    ) {
      const before = this.active();
      const result = await super.createPrice(input);
      this.afterWrite(`createPrice (${String(input.amount)})`, before);
      return result;
    }

    override async setPriceActive(id: string, active: boolean) {
      const before = this.active();
      await super.setPriceActive(id, active);
      this.afterWrite(`${active ? 'activate' : 'archive'} price ${id}`, before);
    }

    override async createLink(
      input: Parameters<InstanceType<typeof FakeStripe>['createLink']>[0],
    ) {
      const before = this.active();
      const result = await super.createLink(input);
      this.afterWrite(`createLink on ${input.priceId}`, before);
      return result;
    }

    override async updateLink(
      id: string,
      changes: Parameters<InstanceType<typeof FakeStripe>['updateLink']>[1],
    ) {
      const before = this.active();
      await super.updateLink(id, changes);
      const link = this.state.links.get(id);
      if (link?.limit != null && link.count >= link.limit) link.active = false;
      const what =
        changes.active === undefined
          ? changes.limit === undefined
            ? 'update'
            : `limit ${String(changes.limit)} on`
          : changes.active
            ? 'activate'
            : 'close';
      this.afterWrite(`${what} link ${id}`, before);
    }
  }
  return Watching;
}

// Every case gets fresh state. Reuse the class across millions of cases.
const WatchedGateway = watchedGateway();

function build(start: Start): Watched {
  const fake = new WatchedGateway();
  fake.state.products.set(PRODUCT, {
    id: PRODUCT,
    name: full.product.name,
    active: true,
  });
  start.prices.forEach((slot, i) => {
    if (slot === null) return;
    fake.state.prices.set(priceId(i), {
      id: priceId(i),
      productId: PRODUCT,
      amount:
        slot.amount === 'good' ? amountOf(slot.tier) : amountOf(slot.tier) + 1,
      currency: specOf(slot.tier).price.currency,
      lookupKey: slot.key ? keyOf(slot.tier) : null,
      active: slot.active,
    });
  });
  start.links.forEach((slot, i) => {
    if (slot === null) return;
    const settings = specOf(slot.tier).link;
    const link: ObservedLink = {
      id: linkId(i),
      active: slot.active,
      url: `https://buy.stripe.com/test_${linkId(i)}`,
      created: i + 1,
      priceId: priceId(slot.price),
      lineItemId: `li_l${String(i + 1)}`,
      quantity: 1,
      adjustableQuantityEnabled: false,
      limit: slot.limit,
      count: slot.count,
      redirectUrl: settings.redirectUrl,
      inactiveMessage: settings.inactiveMessage,
      allowPromotionCodes: settings.allowPromotionCodes,
      automaticTax: false,
      termsRequired: settings.termsRequired,
      nameRequired: settings.nameRequired,
      customerCreation: settings.customerCreation,
      paymentMetadata: { ...settings.paymentMetadata },
      customFields: settings.customFields.map((f) => ({ ...f })),
      paymentMethodTypes: [...settings.paymentMethodTypes],
      metadata: { ...settings.metadata },
    };
    fake.state.links.set(link.id, link);
  });
  return fake;
}

async function syncOnce(fake: Watched, clock: Clock) {
  const want = wants[clock];
  for (let pass = 0; pass < 4; pass += 1) {
    const actions = plan(want, await observe(fake, want));
    if (actions.length === 0) return;
    await apply(fake, actions);
  }
}

async function converged(
  fake: Watched,
  clock: Clock,
): Promise<{ p1?: string; p5?: string }> {
  const want = wants[clock];
  const late = clock === 'after';
  const result: { p1?: string; p5?: string } = {};
  const links = [...fake.state.links.values()].filter((l) => !isTest(l));
  const activeLinks = links.filter((l) => l.active);
  const prices = [...fake.state.prices.values()];
  if (late) {
    const early = activeLinks.filter((l) => tierOfLink(l) === 'early');
    const earlyPrices = prices.filter(
      (p) => p.active && p.lookupKey === keyOf('early'),
    );
    if (early.length > 0 || earlyPrices.length > 0) {
      result.p5 = `after the cut-off ${String(early.length)} early links and ${String(earlyPrices.length)} early prices are still active`;
    }
  }
  const wantedTiers = want.tiers.map((t) => t.tier);
  const activePrices = prices.filter((p) => p.active);
  const problem = (text: string) => {
    result.p1 ??= text;
  };
  if (activePrices.length !== wantedTiers.length) {
    problem(
      `${String(activePrices.length)} active prices, expected ${String(wantedTiers.length)}`,
    );
  }
  const left = Math.max(
    0,
    CAPACITY - links.reduce((sum, l) => sum + l.count, 0),
  );
  const gross = links
    .filter((l) => tierOfLink(l) === 'early')
    .reduce((sum, l) => sum + l.count, 0);
  const minimumStandard = left >= 2 ? 1 : 0;
  const standardShare = late
    ? left
    : Math.max(
        minimumStandard,
        left - Math.max(0, (want.earlyPlaces ?? Infinity) - gross),
      );
  const share: Record<TierName, number> = {
    early: late ? 0 : left - standardShare,
    standard: standardShare,
  };
  for (const tier of wantedTiers) {
    const price = activePrices.find(
      (p) =>
        p.lookupKey === keyOf(tier) &&
        p.amount === amountOf(tier) &&
        p.currency === specOf(tier).price.currency,
    );
    if (price === undefined) {
      problem(`no active ${tier} price with the file amount holding its key`);
      continue;
    }
    const mine = activeLinks.filter((l) => tierOfLink(l) === tier);
    if (share[tier] === 0) {
      if (mine.length > 0) {
        problem(
          `${tier} has no share but ${String(mine.length)} links are active`,
        );
      }
      continue;
    }
    if (mine.length !== 1) {
      problem(
        `${String(mine.length)} active ${tier} links, expected 1 (share ${String(share[tier])})`,
      );
      continue;
    }
    const [link] = mine;
    if (link?.priceId !== price.id) {
      problem(`the active ${tier} link is not on the ${tier} price`);
    } else if (link.limit !== link.count + share[tier]) {
      problem(
        `the ${tier} link limit is ${String(link.limit)}, expected count ${String(link.count)} plus share ${String(share[tier])}`,
      );
    }
  }
  const next = plan(want, await observe(fake, want));
  if (next.length > 0) {
    problem(
      `a further plan is not empty: ${next.map((a) => a.kind).join(', ')}`,
    );
  }
  return result;
}

const best = new Map<Property, Violation>();
const counts = new Map<Property, number>();

function record(property: Property, size: number, text: string) {
  counts.set(property, (counts.get(property) ?? 0) + 1);
  const held = best.get(property);
  if (held === undefined || size < held.size) {
    best.set(property, { property, size, text });
  }
}

let caseCount = 0;
let startCount = 0;

const isCrash = (error: unknown) =>
  error instanceof Error && error.message.startsWith('fake: crashed');

async function runCase(start: Start, clock: Clock, crashes: readonly number[]) {
  caseCount += 1;
  const fake = build(start);
  let lastCrashed = false;
  let lastError: string | undefined;
  for (const crashAt of crashes) {
    fake.crashAfter(crashAt);
    lastCrashed = false;
    lastError = undefined;
    try {
      await syncOnce(fake, clock);
    } catch (error) {
      lastCrashed = isCrash(error);
      lastError = error instanceof Error ? error.message : String(error);
    }
  }
  fake.crashAfter(Infinity);
  const where = `cap ${String(wants.before.earlyPlaces)}, ${testBookingOn ? 'test booking on, ' : ''}${clock === 'after' ? 'after' : 'before'} the cut-off: ${describeStart(start)}; each run allowed ${crashes.map(String).join(' then ')} writes before it stops`;
  const size = startSize(start) + crashes.reduce((sum, c) => sum + c, 0);
  let finalError: string | undefined;
  try {
    await syncOnce(fake, clock);
  } catch (error) {
    finalError = error instanceof Error ? error.message : String(error);
  }
  const trail = `writes: ${fake.writes.join(' -> ') || 'none'}`;
  for (const { property, text } of fake.found) {
    record(property, size, `${where}. ${text}. ${trail}`);
  }
  if (finalError !== undefined) {
    record('P1', size, `${where}. the full run threw: ${finalError}. ${trail}`);
  } else {
    const problem = await converged(fake, clock);
    const note =
      lastError !== undefined && !lastCrashed
        ? ` (an earlier run threw: ${lastError})`
        : '';
    if (problem.p1 !== undefined) {
      record('P1', size, `${where}. ${problem.p1}${note}. ${trail}`);
    }
    if (problem.p5 !== undefined) {
      record('P5', size, `${where}. ${problem.p5}${note}. ${trail}`);
    }
  }
  return lastCrashed;
}

async function exploreAll() {
  for (const start of starts()) {
    startCount += 1;
    for (const clock of ['before', 'after'] as const) {
      for (let first = 0; ; first += 1) {
        if (!(await runCase(start, clock, [first]))) break;
        for (
          let second = 0;
          await runCase(start, clock, [first, second]);
          second += 1
        );
      }
    }
  }
}

const SANDBOX_KEY = ['rk', 'test', 'SECRETSECRET1234567890'].join('_');

async function wrongAccount(start: Start) {
  const dir = mkdtempSync(path.join(tmpdir(), 'formal-workshops-'));
  writeFileSync(
    path.join(dir, 'one.json'),
    JSON.stringify({
      ...workshopInput,
      capacity: CAPACITY,
      testBooking: testBookingOf(testBookingOn),
    }),
  );
  const fake = new FakeStripe('acct_someoneelse');
  const source = build(start);
  for (const [name, map] of [
    ['products', source.state.products],
    ['prices', source.state.prices],
    ['links', source.state.links],
  ] as const) {
    for (const [id, value] of map) {
      (fake.state[name] as Map<string, unknown>).set(
        id,
        structuredClone(value),
      );
    }
  }
  const snapshot = () =>
    JSON.stringify([
      [...fake.state.products],
      [...fake.state.prices],
      [...fake.state.links],
      [...fake.state.promos],
      [...fake.state.coupons],
    ]);
  const before = snapshot();
  let outcome = 'the run was accepted';
  try {
    await cliModule.run({
      argv: ['--apply', '--site-url', 'https://workshop.example'],
      siteFile: path.join(import.meta.dirname, '../../src/content/site.json'),
      env: { STRIPE_SECRET_KEY: SANDBOX_KEY },
      workshopsDir: dir,
      createGateway: () => fake,
      out: () => undefined,
      now: BEFORE_CUTOFF,
    });
  } catch {
    outcome = 'rejected';
  }
  const where = `cap ${String(wants.before.earlyPlaces)}, ${testBookingOn ? 'test booking on, ' : ''}${describeStart(start)}`;
  if (outcome !== 'rejected') {
    record(
      'P3',
      startSize(start),
      `${where}. A key from another account: the run was accepted`,
    );
  }
  if (fake.writeCalls > 0 || snapshot() !== before) {
    record(
      'P3',
      startSize(start),
      `${where}. A key from another account: ${String(fake.writeCalls)} writes happened (${fake.calls.join(', ')})`,
    );
  }
}

const p3Starts: Start[] = [
  { prices: [null, null], links: [null, null] },
  {
    prices: [
      { tier: 'standard', amount: 'bad', active: true, key: true },
      null,
    ],
    links: [
      { tier: 'standard', price: 0, active: true, count: 1, limit: 3 },
      null,
    ],
  },
  {
    prices: [
      { tier: 'standard', amount: 'good', active: true, key: true },
      { tier: 'early', amount: 'good', active: true, key: true },
    ],
    links: [
      { tier: 'standard', price: 0, active: true, count: 0, limit: 1 },
      { tier: 'early', price: 1, active: true, count: 0, limit: 3 },
    ],
  },
];

for (const places of [undefined, 1]) {
  beforeAll(async () => {
    const began = performance.now();
    for (const enabled of [false, true]) {
      testBookingOn = enabled;
      wants = wantsFor(enabled, places);
      for (const start of p3Starts) await wrongAccount(start);
      await exploreAll();
    }
    const elapsedMs = performance.now() - began;
    process.stdout.write(
      `formal sync harness through cap ${String(places)}: ${String(startCount)} start states, ${String(caseCount)} (start, clock, crash point) cases, ${String(Math.round(elapsedMs / 100) / 10)} s this pass, source ${sourceDir}\n`,
    );
  });
}

const labels: Record<Property, string> = {
  P1: 'P1 converges to the right prices and links for the clock, with count plus share as each limit, and a further plan is empty',
  P2a: 'P2a no write opens a link on the file price while a link of its tier is active on another price',
  P2b: 'P2b no write archives a price that an active link uses',
  P3: 'P3 a key from another account is rejected with no write',
  P4: 'P4 no write raises the places that can still be sold above the one pool',
  P5: 'P5 after the cut-off no early link or early price stays active',
};

describe('the sync planner against every bounded Stripe state', () => {
  it.each(['P1', 'P2a', 'P2b', 'P3', 'P4', 'P5'] as const)('%s', (property) => {
    const found = best.get(property);
    expect(
      found === undefined
        ? undefined
        : `${labels[property]} FAILED in ${String(counts.get(property))} cases. Smallest: ${found.text}`,
    ).toBeUndefined();
  });

  it('covers a non-trivial space', () => {
    expect(startCount).toBeGreaterThan(1000);
    expect(caseCount).toBeGreaterThan(startCount);
  });
});
