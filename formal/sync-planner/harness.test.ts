/*
 * Whatever state Stripe is in, including a run that died half way, does running
 * sync again always end with exactly one active price on one active link, and
 * never leave a buyer able to pay both the old and the new price at once, and
 * never write when the key belongs to another account than the pinned one?
 *
 * Leg B of task 6.12: every start state in a bounded space, every crash point,
 * the real planner and the FakeStripe. Promotions and coupons are out of scope.
 * SYNC_SRC names the source directory to check; the default is the repo's src.
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import type * as ApplyModule from '../../src/stripe/apply';
import type * as CliModule from '../../src/stripe/cli';
import type * as DesiredModule from '../../src/stripe/desired';
import type * as FakeModule from '../../src/stripe/fake';
import type { Desired, ObservedLink } from '../../src/stripe/model';
import type * as PlanModule from '../../src/stripe/plan';
import { workshopInput, workshopWith } from '../../tests/unit/stripe-support';

type Property = 'P1' | 'P2a' | 'P2b' | 'P3';

interface PriceSlot {
  readonly amount: 'good' | 'bad';
  readonly active: boolean;
}
interface LinkSlot {
  readonly price: 0 | 1 | 2;
  readonly active: boolean;
  readonly sold: 0 | 2;
}
export interface Start {
  readonly prices: readonly [
    PriceSlot | null,
    PriceSlot | null,
    PriceSlot | null,
  ];
  readonly keyHolder: 0 | 1 | 2 | null;
  readonly links: readonly [LinkSlot | null, LinkSlot | null];
}

interface Violation {
  readonly property: Property;
  readonly size: number;
  readonly text: string;
}

const here = path.dirname(fileURLToPath(import.meta.url));
// eslint-disable-next-line no-restricted-syntax -- SYNC_SRC is this harness's own switch, not an app variable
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

const CAPACITY = 5;
const SOLD = 2;
const workshop = workshopWith({ earlyBird: undefined, capacity: CAPACITY });
const want: Desired = desiredModule.desiredFrom(
  workshop,
  'https://workshop.example',
);
const KEY = want.price.lookupKey;
const PRODUCT = want.product.id;

const priceId = (slot: number) => `price_p${String(slot + 1)}`;
const linkId = (slot: number) => `plink_l${String(slot + 1)}`;

function* starts(): Generator<Start> {
  const priceOptions: (PriceSlot | null)[] = [null];
  for (const amount of ['good', 'bad'] as const) {
    for (const active of [true, false]) priceOptions.push({ amount, active });
  }
  const rank = (slot: PriceSlot | null) => priceOptions.indexOf(slot);
  for (const p1 of priceOptions) {
    for (const p2 of priceOptions) {
      if (rank(p2) < rank(p1)) continue;
      for (const p3 of priceOptions) {
        if (rank(p3) < rank(p2)) continue;
        const prices = [p1, p2, p3] as const;
        const present = ([0, 1, 2] as const).filter((i) => prices[i] !== null);
        const linkOptions: (LinkSlot | null)[] = [null];
        for (const price of present) {
          for (const active of [true, false]) {
            for (const sold of [0, SOLD] as const) {
              linkOptions.push({ price, active, sold });
            }
          }
        }
        for (const keyHolder of [null, ...present]) {
          for (const l1 of linkOptions) {
            for (const l2 of linkOptions) {
              const start: Start = { prices, keyHolder, links: [l1, l2] };
              if (includeClosedLinks || !onlyClosedLinksOnFilePrice(start)) {
                yield start;
              }
            }
          }
        }
      }
    }
  }
}

// eslint-disable-next-line no-restricted-syntax -- a switch of this harness, not an app variable
const includeClosedLinks = process.env.FORMAL_CLOSED_LINKS === '1';

function onlyClosedLinksOnFilePrice(start: Start): boolean {
  const holder = start.keyHolder;
  if (holder === null) return false;
  const price = start.prices[holder];
  if (price?.amount !== 'good' || !price.active) return false;
  const onIt = start.links.filter((l) => l?.price === holder);
  return onIt.length > 0 && onIt.every((l) => l?.active === false);
}

function startSize(start: Start): number {
  const prices = start.prices.filter((p) => p !== null).length;
  const links = start.links.filter((l) => l !== null);
  return prices + links.length + links.filter((l) => l.sold > 0).length;
}

function describeStart(start: Start): string {
  const prices = start.prices.map((slot, i) =>
    slot === null
      ? undefined
      : `price ${priceId(i)} (${slot.amount === 'good' ? 'the file amount' : 'another amount'}, ${slot.active ? 'active' : 'archived'}${start.keyHolder === i ? ', holds the lookup key' : ''})`,
  );
  const links = start.links.map((slot, i) =>
    slot === null
      ? undefined
      : `link ${linkId(i)}${i === 0 ? ' (older)' : ' (newer)'} on ${priceId(slot.price)} (${slot.active ? 'active' : 'inactive'}, ${String(slot.sold)} sold)`,
  );
  const all = [...prices, ...links].filter((x) => x !== undefined);
  return all.length === 0 ? 'an account with only the product' : all.join('; ');
}

function priceIsFiles(price: { amount: number | null; currency: string }) {
  return (
    price.amount === want.price.amount && price.currency === want.price.currency
  );
}

interface Snapshot {
  readonly links: Map<string, string>;
  readonly stranded: Set<string>;
}

type Watched = InstanceType<typeof FakeStripe> & {
  readonly writes: string[];
  readonly found: { property: Property; text: string }[];
};

function makeWatched(): Watched {
  class Watching extends FakeStripe {
    readonly writes: string[] = [];
    readonly found: { property: Property; text: string }[] = [];

    private active() {
      const links = new Map(
        [...this.state.links.values()]
          .filter((l) => l.active)
          .map((l) => [l.id, l.priceId]),
      );
      const stranded = new Set(
        [...links]
          .filter(([, p]) => this.state.prices.get(p)?.active !== true)
          .map(([id]) => id),
      );
      return { links, stranded };
    }

    private afterWrite(label: string, before: Snapshot) {
      this.writes.push(label);
      const { links: after, stranded } = this.active();
      const price = (id: string) => this.state.prices.get(id);
      for (const id of stranded) {
        if (!before.stranded.has(id)) {
          this.found.push({
            property: 'P2b',
            text: `after write "${label}", link ${id} is active on an archived price`,
          });
        }
      }
      for (const [id, p] of after) {
        const target = price(p);
        const isNew = !before.links.has(id);
        const onFilesPrice =
          target?.active === true &&
          target.lookupKey === KEY &&
          priceIsFiles(target);
        if (isNew && onFilesPrice) {
          const other = [...after].find(([, q]) => q !== p);
          if (other !== undefined) {
            this.found.push({
              property: 'P2a',
              text: `after write "${label}", link ${id} on the file's price is active while link ${other[0]} on ${other[1]} is still active`,
            });
          }
        }
      }
    }

    override async createProduct(input: { id: string; name: string }) {
      const before = this.active();
      const result = await super.createProduct(input);
      this.afterWrite('createProduct', before);
      return result;
    }

    override async updateProduct(id: string, input: { name: string }) {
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
      const what =
        changes.active === undefined
          ? 'update'
          : changes.active
            ? 'activate'
            : 'close';
      this.afterWrite(`${what} link ${id}`, before);
    }
  }
  return new Watching();
}

function build(start: Start): Watched {
  const fake = makeWatched();
  fake.state.products.set(PRODUCT, { id: PRODUCT, name: want.product.name });
  start.prices.forEach((slot, i) => {
    if (slot === null) return;
    fake.state.prices.set(priceId(i), {
      id: priceId(i),
      productId: PRODUCT,
      amount:
        slot.amount === 'good' ? want.price.amount : want.price.amount + 1,
      currency: want.price.currency,
      lookupKey: start.keyHolder === i ? KEY : null,
      active: slot.active,
    });
  });
  start.links.forEach((slot, i) => {
    if (slot === null) return;
    const link: ObservedLink = {
      id: linkId(i),
      active: slot.active,
      url: `https://buy.stripe.com/test_${linkId(i)}`,
      created: i + 1,
      priceId: priceId(slot.price),
      lineItemId: `li_l${String(i + 1)}`,
      quantity: 1,
      adjustableQuantityEnabled: false,
      limit: want.link.limit,
      count: slot.sold,
      redirectUrl: want.link.redirectUrl,
      inactiveMessage: want.link.inactiveMessage,
      allowPromotionCodes: want.link.allowPromotionCodes,
      automaticTax: false,
      metadata: { ...want.link.metadata },
    };
    fake.state.links.set(link.id, link);
  });
  return fake;
}

async function syncOnce(fake: Watched) {
  const actions = plan(want, await observe(fake, want));
  await apply(fake, actions);
}

async function converged(
  fake: Watched,
  start: Start,
): Promise<string | undefined> {
  const prices = [...fake.state.prices.values()].filter((p) => p.active);
  if (prices.length !== 1) {
    return `${String(prices.length)} active prices, expected 1`;
  }
  const [price] = prices;
  if (price === undefined || !priceIsFiles(price) || price.lookupKey !== KEY) {
    return 'the active price is not the file price holding the lookup key';
  }
  const links = [...fake.state.links.values()].filter((l) => l.active);
  if (links.length !== 1) {
    return `${String(links.length)} active links, expected 1`;
  }
  const [link] = links;
  if (link?.priceId !== price.id) {
    return `the active link is on ${String(link?.priceId)}, not on the active price ${price.id}`;
  }
  const startLinks = start.links.flatMap((slot, i) =>
    slot === null ? [] : [linkId(i)],
  );
  if (!startLinks.includes(link.id)) {
    const carried = [...fake.state.links.values()]
      .filter((l) => startLinks.includes(l.id) && l.priceId !== price.id)
      .reduce((sum, l) => sum + l.count, 0);
    if (link.limit !== CAPACITY - carried) {
      return `the new link limit is ${String(link.limit)}, expected ${String(CAPACITY - carried)} (capacity minus ${String(carried)} places sold on older links)`;
    }
  }
  const next = plan(want, await observe(fake, want));
  if (next.length > 0) {
    return `a further plan is not empty: ${next.map((a) => a.kind).join(', ')}`;
  }
  return undefined;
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

async function runCase(start: Start, crashes: readonly number[]) {
  caseCount += 1;
  const fake = build(start);
  let lastCrashed = false;
  let lastError: string | undefined;
  for (const crashAt of crashes) {
    fake.crashAfter(crashAt);
    lastCrashed = false;
    lastError = undefined;
    try {
      await syncOnce(fake);
    } catch (error) {
      lastCrashed = isCrash(error);
      lastError = error instanceof Error ? error.message : String(error);
    }
  }
  fake.crashAfter(Infinity);
  const where = `${describeStart(start)}; each run allowed ${crashes.map(String).join(' then ')} writes before it stops`;
  const size = startSize(start) + crashes.reduce((sum, c) => sum + c, 0);
  let finalError: string | undefined;
  try {
    await syncOnce(fake);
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
    const problem = await converged(fake, start);
    if (problem !== undefined) {
      const note =
        lastError !== undefined && !lastCrashed
          ? ` (an earlier run threw: ${lastError})`
          : '';
      record('P1', size, `${where}. ${problem}${note}. ${trail}`);
    }
  }
  return lastCrashed;
}

async function exploreAll() {
  for (const start of starts()) {
    startCount += 1;
    for (let first = 0; ; first += 1) {
      if (!(await runCase(start, [first]))) break;
      for (let second = 0; await runCase(start, [first, second]); second += 1);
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
      earlyBird: undefined,
      capacity: CAPACITY,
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
      [...fake.state.coupons],
      [...fake.state.promos],
    ]);
  const before = snapshot();
  let outcome = 'the run was accepted';
  try {
    await cliModule.run({
      argv: ['--apply'],
      env: { STRIPE_SECRET_KEY: SANDBOX_KEY },
      workshopsDir: dir,
      createGateway: () => fake,
      out: () => undefined,
    });
  } catch {
    outcome = 'rejected';
  }
  const where = describeStart(start);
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
  { prices: [null, null, null], keyHolder: null, links: [null, null] },
  {
    prices: [{ amount: 'bad', active: true }, null, null],
    keyHolder: 0,
    links: [{ price: 0, active: true, sold: SOLD }, null],
  },
  {
    prices: [{ amount: 'good', active: true }, null, null],
    keyHolder: 0,
    links: [
      { price: 0, active: true, sold: 0 },
      { price: 0, active: true, sold: 0 },
    ],
  },
];

let elapsedMs = 0;

beforeAll(async () => {
  const began = performance.now();
  for (const start of p3Starts) await wrongAccount(start);
  await exploreAll();
  elapsedMs = performance.now() - began;
  process.stdout.write(
    `formal sync harness: ${String(startCount)} start states, ${String(caseCount)} (start, crash point) cases, ${String(Math.round(elapsedMs / 100) / 10)} s, source ${sourceDir}\n`,
  );
});

const labels: Record<Property, string> = {
  P1: 'P1 converges to one active file price on one active link, and a further plan is empty',
  P2a: 'P2a no write opens a link on the file price while a link on another price is active',
  P2b: 'P2b no write archives a price that an active link uses',
  P3: 'P3 a key from another account is rejected with no write',
};

describe('the sync planner against every bounded Stripe state', () => {
  it.each(['P1', 'P2a', 'P2b', 'P3'] as const)('%s', (property) => {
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
