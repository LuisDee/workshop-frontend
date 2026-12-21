import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import type * as HandlerModule from '../../src/availability/handler';
import type * as ParseModule from '../../src/availability/parse';
import type * as LineModule from '../../src/lib/availability-line';
import type * as AvailabilityModule from '../../src/lib/availability';
import type { Site, Workshop } from '../../src/lib/content-schema';
import type * as PriceModule from '../../src/lib/price';
import type * as SeoModule from '../../src/lib/seo';
import type * as BlockModule from '../../src/lib/workshop-block';
import type * as ApplyModule from '../../src/stripe/apply';
import type * as DesiredModule from '../../src/stripe/desired';
import type * as FakeModule from '../../src/stripe/fake';
import type { ObservedLink } from '../../src/stripe/model';
import {
  DEADLINE_EPOCH,
  SITE,
  workshopWith,
} from '../../tests/unit/stripe-support';

type Property = 'S1' | 'S2' | 'S3';
type Tier = 'early' | 'standard';
type Places = ReturnType<typeof ParseModule.parsePlaces>;

const here = path.dirname(fileURLToPath(import.meta.url));
const sourceDir = process.env.AVAIL_SRC ?? path.resolve(here, '../../src');
const patched = process.env.AVAIL_SRC !== undefined;
const load = <T>(file: string): Promise<T> =>
  import(/* @vite-ignore */ path.join(sourceDir, file)) as Promise<T>;

const [
  handlerModule,
  parseModule,
  lineModule,
  availabilityModule,
  priceModule,
  seoModule,
  blockModule,
  applyModule,
  desiredModule,
  fakeModule,
] = await Promise.all([
  load<typeof HandlerModule>('availability/handler.ts'),
  load<typeof ParseModule>('availability/parse.ts'),
  load<typeof LineModule>('lib/availability-line.ts'),
  load<typeof AvailabilityModule>('lib/availability.ts'),
  load<typeof PriceModule>('lib/price.ts'),
  load<typeof SeoModule>('lib/seo.ts'),
  load<typeof BlockModule>('lib/workshop-block.ts'),
  load<typeof ApplyModule>('stripe/apply.ts'),
  load<typeof DesiredModule>('stripe/desired.ts'),
  load<typeof FakeModule>('stripe/fake.ts'),
]);
const { createAvailabilityHandler } = handlerModule;
const { parsePlaces } = parseModule;
const { availabilityLine } = lineModule;
const { FakeStripe } = fakeModule;

const CAPACITY = 3;
const TICK_MS = 15_000;
const FRESH_MS = 30_000;
const CACHE_MS = 30_000;
const DEADLINE_TICK = 3;
const HORIZON = Number(process.env.AVAIL_HORIZON ?? '5');
const BASE_MS = DEADLINE_EPOCH * 1000 - DEADLINE_TICK * TICK_MS + TICK_MS / 2;
const at = (tick: number) => new Date(BASE_MS + tick * TICK_MS);
const seconds = (tick: number) => `${String(tick * 15)} s`;

const workshops = new Map<number, Workshop>();
const workshopOf = (capacity: number): Workshop => {
  let held = workshops.get(capacity);
  if (held === undefined) {
    held = workshopWith({ capacity });
    workshops.set(capacity, held);
  }
  return held;
};
const SLUG = workshopOf(CAPACITY).slug;
const DEADLINE_MS = DEADLINE_EPOCH * 1000;

type Mode = 'real' | 'F1' | 'raise' | 'lower';
const EDIT: Record<Mode, 'none' | 'raise' | 'lower'> = {
  real: 'none',
  F1: 'none',
  raise: 'raise',
  lower: 'lower',
};

interface FakeState {
  readonly products: [string, unknown][];
  readonly prices: [string, unknown][];
  readonly links: [string, ObservedLink][];
}

interface Held {
  readonly body: unknown;
  readonly open: number;
  readonly at: number;
}

interface ClientRead {
  readonly places: Places;
  readonly fetchedAt: number;
  readonly open: number;
}

interface Click {
  readonly built: number;
  readonly at: number;
  readonly fresh: boolean;
  readonly charge: number;
}

interface World {
  readonly t: number;
  readonly stripe: FakeState;
  readonly buyers: readonly ('none' | Tier | 'done')[];
  readonly cdn: Held | null;
  readonly read: ClientRead | null;
  readonly synced: boolean;
  readonly built: number;
  readonly seen: number | null;
  readonly click: Click | null;
  readonly capFile: number;
  readonly capStripe: number;
  readonly capDep: number;
}

interface Violation {
  readonly property: Property;
  readonly text: string;
  readonly path: readonly string[];
}

const snapshot = (fake: InstanceType<typeof FakeStripe>): FakeState => ({
  products: structuredClone([...fake.state.products]),
  prices: structuredClone([...fake.state.prices]),
  links: structuredClone([...fake.state.links]),
});

function restore(state: FakeState): InstanceType<typeof FakeStripe> {
  const fake = new FakeStripe();
  for (const [id, value] of structuredClone(state.products)) {
    fake.state.products.set(id, value as never);
  }
  for (const [id, value] of structuredClone(state.prices)) {
    fake.state.prices.set(id, value as never);
  }
  for (const [id, value] of structuredClone(state.links)) {
    fake.state.links.set(id, value);
  }
  return fake;
}

const linkOf = (fake: InstanceType<typeof FakeStripe>, tier: Tier) =>
  [...fake.state.links.values()].find(
    (l) => desiredModule.roleOfLink(l) === tier,
  );

const poolOf = (fake: InstanceType<typeof FakeStripe>) =>
  [...fake.state.links.values()].reduce((sum, l) => sum + l.count, 0);

const openPlaces = (fake: InstanceType<typeof FakeStripe>) =>
  [...fake.state.links.values()].reduce(
    (sum, l) => sum + (l.active ? Math.max(0, (l.limit ?? 0) - l.count) : 0),
    0,
  );

const isOpen = (link: ObservedLink | undefined): link is ObservedLink =>
  link !== undefined &&
  link.active &&
  (link.limit === null || link.count < link.limit);

async function syncAt(
  fake: InstanceType<typeof FakeStripe>,
  tick: number,
  capacity: number,
) {
  const desired = desiredModule.desiredFrom(
    workshopOf(capacity),
    SITE,
    at(tick),
  );
  await applyModule.sync(fake, desired);
}

function* initialWorlds(): Generator<Promise<World>> {
  for (const early of [0, 1]) {
    for (const standard of [0, 1]) {
      yield (async () => {
        const fake = new FakeStripe();
        await syncAt(fake, 0, CAPACITY);
        if (early > 0) {
          const link = linkOf(fake, 'early') ?? linkOf(fake, 'standard');
          fake.sell(link?.id ?? '', early);
        }
        if (standard > 0) fake.sell(linkOf(fake, 'standard')?.id ?? '', 1);
        await syncAt(fake, 0, CAPACITY);
        return {
          t: 0,
          stripe: snapshot(fake),
          buyers: ['none', 'none'],
          cdn: null,
          read: null,
          synced: true,
          built: 0,
          seen: null,
          click: null,
          capFile: CAPACITY,
          capStripe: CAPACITY,
          capDep: CAPACITY,
        };
      })();
    }
  }
}

type Reader = 'ok' | 'fails' | 'malformed';

async function handle(
  fake: InstanceType<typeof FakeStripe>,
  world: World,
  reader: Reader,
): Promise<{ body: unknown; maxAge: number | undefined }> {
  let directive: false | { maxAge: number } | undefined;
  const handler = createAvailabilityHandler({
    findWorkshop: (slug) =>
      Promise.resolve(slug === SLUG ? workshopOf(world.capDep) : undefined),
    offline: false,
    key: 'rk_test_formal',
    log: () => undefined,
    now: () => at(world.t),
    makeReader: () =>
      Promise.resolve({
        listLinks: async () => {
          if (reader === 'fails') throw new Error('stripe is down');
          const links = await fake.listLinks();
          const [first] = links;
          if (reader === 'malformed' && first !== undefined) first.count = 1.5;
          return links;
        },
      }),
  });
  const response = await handler({
    params: { slug: SLUG },
    cache: {
      set: (options) => {
        directive = options;
      },
    },
  });
  return {
    body: await response.json(),
    maxAge:
      directive === false || directive === undefined
        ? undefined
        : directive.maxAge,
  };
}

const cacheOf = (world: World, nowMs: number): Held | null =>
  world.cdn !== null && nowMs - world.cdn.at < CACHE_MS ? world.cdn : null;

const lineAt = (world: World) =>
  availabilityLine(
    world.read === null
      ? undefined
      : { places: world.read.places, fetchedAt: world.read.fetchedAt },
    at(world.t).getTime(),
  );

const cents = (text: string): number[] =>
  [...text.matchAll(/\$([\d,]+(?:\.\d+)?)/g)].map((m) =>
    Math.round(Number((m[1] ?? '0').replace(/,/g, '')) * 100),
  );

function claims(
  builtAt: number,
  nowMs: number,
  fresh: boolean,
  mode: Mode,
): { text: string; claim: number }[] {
  const workshop = workshopOf(CAPACITY);
  const when = at(builtAt);
  const view = blockModule.workshopBlockView(
    workshop,
    availabilityModule.unknownPlaces,
    when,
  );
  const input = { workshop, siteUrl: SITE, now: when } as unknown as Parameters<
    typeof seoModule.eventJsonLd
  >[0];
  const ld = seoModule.eventJsonLd({ ...input, site: {} as Site });
  const out: { text: string; claim: number }[] = [];
  const jsonPrice = Math.round(Number(ld.offers.price) * 100);
  const ends = 'validThrough' in ld.offers;
  out.push({
    text: `the structured data price ${ld.offers.price}${ends ? ' valid through its end date' : ' with no end date'}`,
    claim: ends && nowMs > DEADLINE_MS ? Infinity : jsonPrice,
  });
  if (!fresh) {
    const [headline = 0] = cents(view.price);
    out.push({ text: `the headline price "${view.price}"`, claim: headline });
    if (view.earlyBird !== undefined) {
      const [first = 0, second = first] = cents(view.earlyBird);
      const until = view.earlyBird.includes(' until ');
      out.push({
        text: `the sentence "${view.earlyBird}"`,
        claim: until && nowMs > DEADLINE_MS ? second : first,
      });
    }
  }
  if (mode === 'F1') {
    const text = seoModule.description({ ...input, site: {} as Site });
    const [first = 0] = cents(text);
    out.push({ text: `the meta description "${text}"`, claim: first });
  }
  return out;
}

async function successors(
  world: World,
  mode: Mode,
): Promise<{ label: string; world: World }[]> {
  const out: { label: string; world: World }[] = [];
  const base = (
    changes: Partial<World>,
    fake?: InstanceType<typeof FakeStripe>,
  ) =>
    ({
      ...world,
      ...(fake === undefined ? {} : { stripe: snapshot(fake) }),
      ...changes,
    }) satisfies World;
  const nowMs = at(world.t).getTime();
  const fakeNow = () => restore(world.stripe);
  const reading = fakeNow();

  if (world.t < HORIZON) {
    out.push({
      label: `${String(TICK_MS / 1000)} seconds pass`,
      world: base({ t: world.t + 1, synced: false }),
    });
  }
  if (!world.synced) {
    const fake = fakeNow();
    await syncAt(fake, world.t, world.capFile);
    out.push({
      label: 'the sync job runs',
      world: base({ synced: true, capStripe: world.capFile }, fake),
    });
  }
  world.buyers.forEach((state, index) => {
    const replace = (value: 'none' | Tier | 'done') =>
      world.buyers.map((b, i) => (i === index ? value : b));
    if (state === 'none') {
      for (const tier of ['early', 'standard'] as const) {
        if (isOpen(linkOf(reading, tier))) {
          out.push({
            label: `buyer ${String(index + 1)} opens a checkout on the ${tier} link`,
            world: base({ buyers: replace(tier) }),
          });
        }
      }
    } else if (state !== 'done') {
      const fake = fakeNow();
      const link = linkOf(fake, state);
      if (isOpen(link)) {
        fake.sell(link.id, 1);
        out.push({
          label: `buyer ${String(index + 1)} pays on the ${state} link and takes a place`,
          world: base({ buyers: replace('done') }, fake),
        });
      } else {
        out.push({
          label: `buyer ${String(index + 1)} presses pay on the closed ${state} link and is refused`,
          world: base({ buyers: replace('done') }),
        });
      }
    }
  });
  const cached = cacheOf(world, nowMs);
  const open = openPlaces(reading);
  const fetched = (places: Places) =>
    base({ read: { places, fetchedAt: nowMs, open } });
  if (cached !== null) {
    out.push({
      label: 'the page asks for places and the cache answers',
      world: base({
        read: {
          places: parsePlaces(cached.body),
          fetchedAt: nowMs,
          open: cached.open,
        },
      }),
    });
  } else {
    for (const reader of ['ok', 'fails', 'malformed'] as const) {
      const fake = fakeNow();
      const { body, maxAge } = await handle(fake, world, reader);
      const label = {
        ok: 'the page asks for places and the endpoint reads Stripe',
        fails: 'the page asks for places and the read fails',
        malformed:
          'the page asks for places and Stripe sends a count that is not a number',
      }[reader];
      const next = fetched(parsePlaces(body));
      out.push({
        label,
        world:
          maxAge === undefined
            ? next
            : { ...next, cdn: { body, open, at: nowMs } },
      });
    }
  }
  if (world.built === 0 && world.t > 0 && world.capStripe === world.capFile) {
    out.push({
      label: 'a new build of the page is deployed',
      world: base({ built: world.t, capDep: world.capFile }),
    });
  }
  if (world.seen === null) {
    out.push({
      label: 'the visitor reads the page or a search result of it',
      world: base({ seen: world.built }),
    });
  } else {
    for (const fresh of [false, true]) {
      const control = fresh ? world.built : world.seen;
      const tier = priceModule.priceAt(workshopOf(CAPACITY), at(control)).tier;
      const fake = fakeNow();
      const link = linkOf(fake, tier);
      const price = isOpen(link)
        ? fake.state.prices.get(link.priceId)
        : undefined;
      out.push({
        label: fresh
          ? 'the visitor presses the buy link on the page deployed now'
          : 'the visitor presses the buy link on the page they loaded',
        world: base({
          click: {
            built: world.seen,
            at: world.t,
            fresh,
            charge: price?.amount ?? 0,
          },
        }),
      });
    }
  }
  if (EDIT[mode] !== 'none' && world.capFile === CAPACITY) {
    out.push({
      label: 'the owner edits the capacity in the workshop file',
      world: base({
        capFile: EDIT[mode] === 'raise' ? CAPACITY + 1 : CAPACITY - 1,
      }),
    });
  }
  return out;
}

function signature(world: World): string {
  if (world.click !== null) return `click ${JSON.stringify(world.click)}`;
  const nowMs = at(world.t).getTime();
  const links = world.stripe.links.map(([, l]) => [
    desiredModule.roleOfLink(l),
    l.active,
    l.count,
    l.limit,
  ]);
  return JSON.stringify([
    world.t,
    links,
    [...world.buyers].sort(),
    cacheOf(world, nowMs),
    world.read,
    world.synced,
    world.built,
    world.seen,
    world.capFile,
    world.capStripe,
    world.capDep,
  ]);
}

function inspect(
  world: World,
  mode: Mode,
): { property: Property; text: string }[] {
  const found: { property: Property; text: string }[] = [];
  const nowMs = at(world.t).getTime();
  const line = lineAt(world);
  if (line.kind === 'sold-out' && world.read !== null && world.read.open > 0) {
    found.push({
      property: 'S1',
      text: `the page says Sold out at ${seconds(world.t)}, but when Stripe was read ${String(world.read.open)} places were open`,
    });
  }
  if (line.kind === 'left' && world.read !== null) {
    const { places, fetchedAt, open } = world.read;
    const readAt =
      places.kind === 'known' ? Date.parse(places.readAt) : Number.NaN;
    const reasons: string[] = [];
    if (places.kind !== 'known') reasons.push('the read is unknown');
    if (nowMs - fetchedAt > FRESH_MS) {
      reasons.push('the page asked more than 30 s ago');
    }
    if (!(nowMs - readAt <= FRESH_MS)) {
      reasons.push('the endpoint read Stripe more than 30 s ago');
    }
    if (line.left !== open) {
      reasons.push(`Stripe had ${String(open)} places open when it was read`);
    }
    if (reasons.length > 0) {
      found.push({
        property: 'S2',
        text: `the page says ${String(line.left)} places left at ${seconds(world.t)}, but ${reasons.join(' and ')}`,
      });
    }
  }
  if (world.click !== null) {
    const { click } = world;
    const nowClick = at(click.at).getTime();
    for (const { text, claim } of claims(
      click.built,
      nowClick,
      click.fresh,
      mode,
    )) {
      if (click.charge > claim) {
        found.push({
          property: 'S3',
          text: `a visitor who read ${text} (page built at ${seconds(click.built)}) pressed the ${click.fresh ? 'link on the page deployed at that time' : 'link on the page they loaded'} at ${seconds(click.at)} and was charged ${(click.charge / 100).toFixed(2)}, more than the ${(claim / 100).toFixed(2)} it says`,
        });
      }
    }
  }
  return found;
}

interface Explored {
  readonly worlds: number;
  readonly found: Map<Property, Violation>;
}

async function explore(
  mode: Mode,
  only: readonly Property[],
): Promise<Explored> {
  const found = new Map<Property, Violation>();
  const seenSignatures = new Set<string>();
  interface Node {
    readonly world: World;
    readonly path: readonly string[];
  }
  let frontier: Node[] = [];
  for (const start of initialWorlds()) {
    const world = await start;
    const sig = signature(world);
    if (seenSignatures.has(sig)) continue;
    seenSignatures.add(sig);
    frontier.push({
      world,
      path: [
        `Stripe holds ${String(poolOf(restore(world.stripe)))} sold places at ${seconds(0)}`,
      ],
    });
  }
  const check = (node: Node) => {
    for (const { property, text } of inspect(node.world, mode)) {
      if (only.includes(property) && !found.has(property)) {
        found.set(property, { property, text, path: node.path });
      }
    }
  };
  frontier.forEach(check);
  while (frontier.length > 0 && (mode === 'real' || found.size < only.length)) {
    const next: Node[] = [];
    for (const node of frontier) {
      if (node.world.click !== null) continue;
      for (const step of await successors(node.world, mode)) {
        const sig = signature(step.world);
        if (seenSignatures.has(sig)) continue;
        seenSignatures.add(sig);
        const child = { world: step.world, path: [...node.path, step.label] };
        check(child);
        next.push(child);
      }
    }
    frontier = next;
  }
  return { worlds: seenSignatures.size, found };
}

const show = (v: Violation | undefined) =>
  v === undefined
    ? ''
    : `${v.text}. Path: ${v.path.map((p, i) => `${String(i)}. ${p}`).join('; ')}`;

describe('the availability line and the price, over the real code', () => {
  let real: Explored;
  beforeAll(async () => {
    real = await explore('real', ['S1', 'S2', 'S3']);
    process.stdout.write(
      `availability harness: ${String(real.worlds)} states over ${String(HORIZON)} ticks\n`,
    );
  });

  it('S1', () => {
    expect(show(real.found.get('S1'))).toBe('');
  });
  it('S2', () => {
    expect(show(real.found.get('S2'))).toBe('');
  });
  it('S3', () => {
    expect(show(real.found.get('S3'))).toBe('');
  });
});

if (!patched) {
  describe('a capacity edit that has reached Stripe', () => {
    for (const mode of ['raise', 'lower'] as const) {
      it(`${mode}: the page is never wrong`, async () => {
        const result = await explore(mode, ['S1', 'S2', 'S3']);
        expect([...result.found.values()].map((v) => show(v))).toStrictEqual(
          [],
        );
      });
    }
  });

  describe('findings that are still open in the real code', () => {
    it('F1 reproduces', async () => {
      const result = await explore('F1', ['S3']);
      const violation = result.found.get('S3');
      expect(violation, 'F1 no longer breaks S3').toBeDefined();
      process.stdout.write(`F1: ${show(violation)}\n`);
    });
  });
}
