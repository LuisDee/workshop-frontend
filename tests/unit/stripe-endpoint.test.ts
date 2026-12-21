import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Stripe from 'stripe';
import { describe, expect, it } from 'vitest';
import { run } from '../../src/stripe/cli';
import { runEndpoint } from '../../src/stripe/endpoint-cli';
import { FakeStripe } from '../../src/stripe/fake';
import {
  FakeEndpoints,
  MemoryStore,
  WriteBudget,
} from '../../src/stripe/fake-endpoint';
import { StripePermissionDenied } from '../../src/stripe/gateway';
import {
  PassNotInstalled,
  createPassStore,
  entryText,
  type PassRun,
} from '../../src/stripe/pass-store';
import { HANDLED_EVENTS } from '../../src/record/events';
import { API_VERSION } from '../../src/stripe/real';
import {
  createRealEndpointGateway,
  desiredEndpoint,
  driftOfEndpoint,
  planEndpoint,
  syncEndpoint,
  unmanagedMessage,
  workerSecretCommand,
  type EndpointAction,
  type ObservedEndpoint,
  type StoreState,
  type StripeEndpointClient,
} from '../../src/stripe/webhook-endpoint';
import { BEFORE, siteFileWith, workshopInput } from './stripe-support';
import { fakeKey } from './fake-keys';

const SITE = 'https://sandbox.workers.example';
const desired = desiredEndpoint(SITE);
const HOST = 'sandbox.workers.example';

const managed = (
  changes: Partial<ObservedEndpoint> = {},
): ObservedEndpoint => ({
  id: 'we_1',
  url: desired.url,
  enabledEvents: [...desired.enabledEvents],
  apiVersion: desired.apiVersion,
  enabled: true,
  managed: true,
  ...changes,
});

describe('the webhook endpoint Stripe should hold', () => {
  it('points at the site and listens for exactly the events the handler records', () => {
    expect(desired).toEqual({
      url: 'https://sandbox.workers.example/api/stripe/webhook',
      enabledEvents: HANDLED_EVENTS,
      apiVersion: API_VERSION,
      metadata: { managedBy: 'workshop-sync' },
    });
  });

  it('does not double a trailing slash in the site address', () => {
    expect(desiredEndpoint(`${SITE}/`).url).toBe(desired.url);
  });
});

const holds = (endpointId: string): StoreState => ({
  kind: 'entry-for',
  endpointId,
});
const missing: StoreState = { kind: 'entry-missing' };

describe('what the endpoint command does about the endpoint', () => {
  const none: EndpointAction = { kind: 'none' };
  const table: [string, ObservedEndpoint[], StoreState, EndpointAction][] = [
    ['there is none', [], holds('we_1'), { kind: 'create' }],
    ['there is none and the store is empty', [], missing, { kind: 'create' }],
    ['it matches and its secret is stored', [managed()], holds('we_1'), none],
    [
      'it matches but no secret is stored',
      [managed()],
      missing,
      {
        kind: 'refuse',
        message: expect.stringContaining('--recreate') as string,
      },
    ],
    [
      'it matches but the stored secret belongs to another endpoint',
      [managed()],
      holds('we_gone'),
      { kind: 'refuse', message: expect.stringContaining('we_gone') as string },
    ],
    [
      'it lists an event too few',
      [managed({ enabledEvents: HANDLED_EVENTS.slice(1) })],
      holds('we_1'),
      {
        kind: 'update',
        id: 'we_1',
        changes: { enabledEvents: HANDLED_EVENTS },
        remove: [],
      },
    ],
    [
      'it lists an extra event',
      [managed({ enabledEvents: [...HANDLED_EVENTS, 'customer.created'] })],
      holds('we_1'),
      {
        kind: 'update',
        id: 'we_1',
        changes: { enabledEvents: HANDLED_EVENTS },
        remove: [],
      },
    ],
    [
      'it lists as many events but one is swapped for another',
      [
        managed({
          enabledEvents: [...HANDLED_EVENTS.slice(1), 'customer.created'],
        }),
      ],
      holds('we_1'),
      {
        kind: 'update',
        id: 'we_1',
        changes: { enabledEvents: HANDLED_EVENTS },
        remove: [],
      },
    ],
    [
      'it lists the events in another order',
      [managed({ enabledEvents: [...HANDLED_EVENTS].reverse() })],
      holds('we_1'),
      none,
    ],
    [
      'it points at an old address',
      [managed({ url: 'https://old.example/api/stripe/webhook' })],
      holds('we_1'),
      {
        kind: 'update',
        id: 'we_1',
        changes: { url: desired.url },
        remove: [],
      },
    ],
    [
      'it is disabled',
      [managed({ enabled: false })],
      holds('we_1'),
      { kind: 'update', id: 'we_1', changes: { enabled: true }, remove: [] },
    ],
    [
      'an endpoint made by hand sits beside it',
      [
        managed(),
        managed({
          id: 'we_hand',
          managed: false,
          url: 'https://elsewhere.example/hook',
        }),
      ],
      holds('we_1'),
      none,
    ],
    [
      'two are managed and the record names the second',
      [managed(), managed({ id: 'we_2' })],
      holds('we_2'),
      { kind: 'prune', keep: 'we_2', remove: ['we_1'] },
    ],
    [
      'two are managed and the record names neither',
      [managed(), managed({ id: 'we_2' })],
      missing,
      {
        kind: 'refuse',
        message: expect.stringContaining('--recreate') as string,
      },
    ],
    [
      'two are managed, the kept one drifted',
      [managed({ enabled: false }), managed({ id: 'we_2' })],
      holds('we_1'),
      {
        kind: 'update',
        id: 'we_1',
        changes: { enabled: true },
        remove: ['we_2'],
      },
    ],
    [
      'it uses another API version',
      [managed({ apiVersion: '2020-01-01' })],
      holds('we_1'),
      {
        kind: 'error',
        message: `we_1 uses API version 2020-01-01, which Stripe cannot change; delete it and run the sync again`,
      },
    ],
  ];

  it.each(table)('when %s', (_name, observed, store, expected) => {
    expect(planEndpoint(desired, observed, store)).toEqual({
      repair: expected,
      reports: [],
    });
  });

  describe('an endpoint the sync did not create, at the address', () => {
    const hand = (id: string, url = desired.url) =>
      managed({ id, managed: false, url });
    const reported = (...ids: string[]) =>
      ids.map((id) => ({ id, url: desired.url }));

    it('is reported and never changes the repair of the managed one', () => {
      const cases: [readonly ObservedEndpoint[], StoreState, EndpointAction][] =
        [
          [[managed(), hand('we_hand')], holds('we_1'), { kind: 'none' }],
          [
            [managed({ enabled: false }), hand('we_a'), hand('we_b')],
            holds('we_1'),
            {
              kind: 'update',
              id: 'we_1',
              changes: { enabled: true },
              remove: [],
            },
          ],
          [
            [
              managed({ enabled: false }),
              { ...hand('we_hand'), enabled: false },
            ],
            holds('we_1'),
            {
              kind: 'update',
              id: 'we_1',
              changes: { enabled: true },
              remove: [],
            },
          ],
        ];
      for (const [observed, store, repair] of cases) {
        const plan = planEndpoint(desired, observed, store);
        expect(plan.repair).toEqual(repair);
        expect(plan.reports.map((r) => r.id)).toEqual(
          observed.filter((e) => !e.managed).map((e) => e.id),
        );
      }
    });

    it('names every one of them', () => {
      expect(
        planEndpoint(
          desired,
          [managed(), hand('we_a'), hand('we_b')],
          holds('we_1'),
        ).reports,
      ).toEqual(reported('we_a', 'we_b'));
      expect(unmanagedMessage(desired, reported('we_a', 'we_b'))).toBe(
        `we_a, we_b already points at ${desired.url} and the sync did not create it, so it will not delete it`,
      );
    });

    it('lists every one of them as drift, not only the first', () => {
      expect(
        driftOfEndpoint(
          desired,
          [managed(), hand('we_a'), hand('we_b'), hand('we_c')],
          holds('we_1'),
        ),
      ).toEqual(
        ['we_a', 'we_b', 'we_c'].map(
          (id) =>
            `webhook endpoint ${id} also delivers to ${desired.url} and the sync did not create it`,
        ),
      );
    });

    it('stops a second endpoint from being made when the sync has none', () => {
      const plan = planEndpoint(desired, [hand('we_hand')], {
        kind: 'entry-missing',
      });
      expect(plan.repair).toMatchObject({
        kind: 'refuse',
        message: expect.stringContaining('we_hand') as string,
      });
      expect(plan.reports).toEqual(reported('we_hand'));
    });

    it('is not seen at another route or at an address that does not parse', () => {
      for (const url of [
        'https://elsewhere.example/api/stripe/webhook',
        `${SITE}/api/stripe/other`,
        `http://${SITE.replace('https://', '')}/api/stripe/webhook`,
        'not a url',
        '',
      ]) {
        expect(
          planEndpoint(
            desired,
            [managed(), hand('we_hand', url)],
            holds('we_1'),
          ).reports,
        ).toEqual([]);
      }
    });

    it.each([
      ['a trailing slash', `${desired.url}/`],
      ['the host in capitals', desired.url.replace(HOST, HOST.toUpperCase())],
      ['an explicit default port', desired.url.replace(HOST, `${HOST}:443`)],
      ['a query string', `${desired.url}?from=dashboard`],
      ['a fragment', `${desired.url}#x`],
      ['a percent-encoded letter', desired.url.replace('webhook', '%77ebhook')],
      ['a double-encoded letter', desired.url.replace('stripe', '%2573tripe')],
      ['a query string after a trailing slash', `${desired.url}/?a=1#b`],
    ])('counts %s as the site address', (_name, url) => {
      const plan = planEndpoint(
        desired,
        [managed(), hand('we_hand', url)],
        holds('we_1'),
      );
      expect(plan.reports).toEqual([{ id: 'we_hand', url }]);
      expect(
        driftOfEndpoint(
          desired,
          [managed(), hand('we_hand', url)],
          holds('we_1'),
        ),
      ).toEqual([
        `webhook endpoint we_hand also delivers to ${desired.url} and the sync did not create it`,
      ]);
      expect(
        planEndpoint(desired, [hand('we_hand', url)], missing).repair.kind,
      ).toBe('refuse');
    });

    it('still matches the managed endpoint by id and its exact address', () => {
      const plan = planEndpoint(
        desired,
        [managed({ url: `${desired.url}/` })],
        holds('we_1'),
      );
      expect(plan).toEqual({
        repair: {
          kind: 'update',
          id: 'we_1',
          changes: { url: desired.url },
          remove: [],
        },
        reports: [],
      });
    });
  });

  it('replaces an endpoint whose secret is not stored only when told to recreate it', () => {
    expect(planEndpoint(desired, [managed()], missing, true).repair).toEqual({
      kind: 'replace',
      remove: ['we_1'],
      reason: 'its signing secret is not stored',
    });
    expect(
      planEndpoint(desired, [managed(), managed({ id: 'we_2' })], missing, true)
        .repair,
    ).toEqual({
      kind: 'replace',
      remove: ['we_1', 'we_2'],
      reason: 'its signing secret is not stored',
    });
  });

  it('replaces an endpoint whose stored secret belongs to another one only when told to recreate it', () => {
    expect(
      planEndpoint(desired, [managed()], holds('we_gone'), true).repair,
    ).toMatchObject({ kind: 'replace', remove: ['we_1'] });
  });

  it('never replaces on a missing entry without --recreate, whatever Stripe holds', () => {
    for (const observed of [
      [managed()],
      [managed(), managed({ id: 'we_2' })],
    ]) {
      expect(planEndpoint(desired, observed, missing).repair.kind).toBe(
        'refuse',
      );
    }
  });

  it.each([
    ['there is no password store', { kind: 'no-store' }],
    ['the entry cannot be read', { kind: 'locked' }],
  ] as const)(
    'refuses, and never replaces, when %s, whatever Stripe holds',
    (_name, store) => {
      for (const observed of [
        [],
        [managed()],
        [managed({ id: 'we_a' }), managed({ id: 'we_b' })],
        [managed({ enabled: false })],
      ]) {
        expect(planEndpoint(desired, observed, store).repair).toMatchObject({
          kind: 'refuse',
        });
      }
    },
  );
});

function seeded(
  ids: readonly string[],
  store: StoreState | 'none',
  budget = new WriteBudget(),
) {
  const stripe = new FakeEndpoints(budget);
  const memory = new MemoryStore(budget);
  for (const id of ids) stripe.seed({ ...managed(), id });
  if (store !== 'none' && store.kind === 'entry-for') {
    memory.record = {
      endpointId: store.endpointId,
      secret: ids.includes(store.endpointId)
        ? stripe.secretOf(store.endpointId)
        : 'whsec_gone',
    };
  }
  return { stripe, memory, budget };
}

describe('the endpoint command makes the endpoint and keeps its secret', () => {
  it('creates it, stores the secret with the endpoint it belongs to, and a second run writes nothing', async () => {
    const stripe = new FakeEndpoints();
    const store = new MemoryStore();
    const first = await syncEndpoint(stripe, store, desired);
    expect(first).toMatchObject({
      action: { kind: 'create' },
      secretSaved: true,
    });
    expect(store.record).toEqual({
      endpointId: 'we_1',
      secret: stripe.secretOf('we_1'),
    });
    const writes = stripe.writeCalls;
    const second = await syncEndpoint(stripe, store, desired);
    expect(second).toEqual({
      action: { kind: 'none' },
      secretSaved: false,
      reports: [],
    });
    expect(stripe.writeCalls).toBe(writes);
    expect(stripe.held()).toHaveLength(1);
  });

  it('repairs a drifted event list in place, and the secret stays', async () => {
    const stripe = new FakeEndpoints();
    const store = new MemoryStore();
    await syncEndpoint(stripe, store, desired);
    const before = store.record;
    await stripe.updateEndpoint('we_1', { enabledEvents: ['refund.created'] });
    const result = await syncEndpoint(stripe, store, desired);
    expect(result.action.kind).toBe('update');
    expect(stripe.held()[0]?.enabledEvents).toEqual(HANDLED_EVENTS);
    expect(store.record).toEqual(before);
  });

  it('turns a disabled endpoint back on', async () => {
    const { stripe, memory } = seeded(['we_off'], holds('we_off'));
    stripe.seed({ ...managed({ enabled: false }), id: 'we_off' });
    await syncEndpoint(stripe, memory, desired);
    expect(stripe.held()[0]?.enabled).toBe(true);
  });

  it('removes the duplicate endpoint a race left, keeping the one whose secret is stored', async () => {
    const { stripe, memory } = seeded(['we_a', 'we_b'], holds('we_b'));
    await syncEndpoint(stripe, memory, desired);
    expect(stripe.held().map((e) => e.id)).toEqual(['we_b']);
    expect(memory.record?.endpointId).toBe('we_b');
  });

  it('writes nothing when the machine cannot hold the secret', async () => {
    for (const mode of ['no-store', 'locked'] as const) {
      const { stripe, memory } = seeded(['we_1'], holds('we_1'));
      memory.mode = mode;
      await expect(syncEndpoint(stripe, memory, desired)).rejects.toThrow(
        /will not touch the endpoint/,
      );
      expect(stripe.writeCalls).toBe(0);
      expect(stripe.held().map((e) => e.id)).toEqual(['we_1']);
    }
  });

  it('keeps the working endpoint when the new secret cannot be stored, and the next run converges', async () => {
    const { stripe, memory } = seeded(['we_old'], 'none');
    memory.failNextSave = true;
    await expect(syncEndpoint(stripe, memory, desired, true)).rejects.toThrow(
      /created we_2 but could not store its signing secret/,
    );
    expect(stripe.held().map((e) => e.id)).toEqual(['we_old', 'we_2']);
    await syncEndpoint(stripe, memory, desired, true);
    expect(stripe.held()).toHaveLength(1);
    expect(memory.record?.secret).toBe(
      stripe.secretOf(memory.record?.endpointId ?? ''),
    );
  });
});

interface World {
  readonly name: string;
  readonly build: (budget: WriteBudget) => ReturnType<typeof seeded>;
  readonly before: number;
}

const worlds: World[] = [
  {
    name: 'no endpoint at all',
    build: (budget) => seeded([], 'none', budget),
    before: 0,
  },
  {
    name: 'an endpoint whose secret was never stored',
    build: (budget) => seeded(['we_old'], 'none', budget),
    before: 1,
  },
  {
    name: 'a stored secret for an endpoint Stripe no longer holds',
    build: (budget) => seeded(['we_old'], holds('we_gone'), budget),
    before: 1,
  },
  {
    name: 'two endpoints and a record that names the first',
    build: (budget) => seeded(['we_a', 'we_b'], holds('we_a'), budget),
    before: 2,
  },
  {
    name: 'two endpoints and no record',
    build: (budget) => seeded(['we_a', 'we_b'], 'none', budget),
    before: 2,
  },
];

async function converges(world: ReturnType<typeof seeded>) {
  await syncEndpoint(world.stripe, world.memory, desired, true);
  const held = world.stripe.held();
  expect(held).toHaveLength(1);
  expect(world.memory.record?.endpointId).toBe(held[0]?.id);
  expect(world.memory.record?.secret).toBe(
    world.stripe.secretOf(held[0]?.id ?? ''),
  );
  const writes = world.stripe.writeCalls;
  await syncEndpoint(world.stripe, world.memory, desired, true);
  expect(world.stripe.writeCalls).toBe(writes);
}

describe('no crash point leaves the site with no endpoint', () => {
  for (const world of worlds) {
    it(`from ${world.name}: stopping before any write, and after each one, then running again`, async () => {
      const complete = world.build(new WriteBudget());
      await syncEndpoint(complete.stripe, complete.memory, desired, true);
      const writes = complete.budget.spent;
      expect(writes).toBeGreaterThan(0);
      for (let allowed = 0; allowed < writes; allowed += 1) {
        const budget = new WriteBudget();
        budget.left = allowed;
        const crashed = world.build(budget);
        await expect(
          syncEndpoint(crashed.stripe, crashed.memory, desired, true),
        ).rejects.toThrow();
        expect(
          crashed.stripe.held().length,
          `${world.name}, crash after ${String(allowed)} writes`,
        ).toBeGreaterThanOrEqual(Math.min(world.before, 1));
        budget.left = Infinity;
        await converges(crashed);
      }
    });
  }
});

describe('two runs at once converge to one endpoint', () => {
  for (const world of worlds) {
    it(`from ${world.name}`, async () => {
      const w = world.build(new WriteBudget());
      const settled = await Promise.allSettled([
        syncEndpoint(w.stripe, w.memory, desired, true),
        syncEndpoint(w.stripe, w.memory, desired, true),
      ]);
      expect(settled.every((r) => r.status === 'fulfilled')).toBe(true);
      expect(w.stripe.held().length).toBeGreaterThan(0);
      await converges(w);
    });
  }

  it('leaves two endpoints for a moment after two fresh runs, and the next run removes the one with no stored secret', async () => {
    const w = seeded([], 'none');
    await Promise.all([
      syncEndpoint(w.stripe, w.memory, desired, true),
      syncEndpoint(w.stripe, w.memory, desired, true),
    ]);
    expect(w.stripe.held().map((e) => e.id)).toEqual(['we_1', 'we_2']);
    await converges(w);
  });
});

describe('the pass store', () => {
  const secret = fakeKey('whsec_', 'neverInArgv12345');
  const dir = mkdtempSync(path.join(tmpdir(), 'pass-store-'));
  writeFileSync(path.join(dir, '.gpg-id'), 'key');
  mkdirSync(path.join(dir, 'stripe'));

  const fakePass = (
    options: { showStatus?: number; shows?: string[] } = {},
  ) => {
    const calls: { args: readonly string[]; stdin: string | undefined }[] = [];
    let saved: string | undefined;
    const run: PassRun = (args, stdin) => {
      calls.push({ args, stdin });
      if (args[0] === 'insert') {
        saved = stdin;
        return Promise.resolve({ status: 0, stdout: '' });
      }
      const stdout = options.shows?.shift() ?? saved ?? '';
      return Promise.resolve({
        status: options.showStatus ?? 0,
        stdout,
      });
    };
    return { run, calls };
  };

  it('puts the record on stdin and never in an argument', async () => {
    const { run, calls } = fakePass();
    const store = createPassStore('stripe/test', run, dir);
    await store.save({ endpointId: 'we_1', secret });
    expect(calls[0]).toEqual({
      args: ['insert', '--multiline', '--force', 'stripe/test'],
      stdin: entryText({ endpointId: 'we_1', secret }),
    });
    expect(JSON.stringify(calls.map((c) => c.args))).not.toContain(secret);
  });

  it('reads back which endpoint the entry belongs to and never gives the secret out', async () => {
    const { run } = fakePass();
    const store = createPassStore('stripe/test', run, dir);
    await store.save({ endpointId: 'we_9', secret });
    const state = await store.read();
    expect(state).toEqual({ kind: 'entry-for', endpointId: 'we_9' });
    expect(JSON.stringify(state)).not.toContain(secret);
  });

  it('says no-store when pass is not installed or the store was never initialised', async () => {
    const absent: PassRun = () => Promise.reject(new PassNotInstalled());
    expect(await createPassStore('e', absent, dir).read()).toEqual({
      kind: 'no-store',
    });
    const empty = mkdtempSync(path.join(tmpdir(), 'pass-empty-'));
    expect(await createPassStore('e', fakePass().run, empty).read()).toEqual({
      kind: 'no-store',
    });
  });

  it('says entry-missing when pass does not have the entry, and locked when it has it and cannot read it', async () => {
    const failing = fakePass({ showStatus: 1 });
    expect(
      await createPassStore('stripe/nope', failing.run, dir).read(),
    ).toEqual({ kind: 'entry-missing' });
    writeFileSync(path.join(dir, 'stripe', 'there.gpg'), 'x');
    expect(
      await createPassStore('stripe/there', failing.run, dir).read(),
    ).toEqual({ kind: 'locked' });
  });

  it('says locked for an entry in another format, never entry-missing, so it is not overwritten', async () => {
    writeFileSync(path.join(dir, 'stripe', 'old.gpg'), 'x');
    for (const shown of [
      'whsec_justTheSecret',
      `${secret}\nendpoint=\n`,
      `${secret}\nendpoint=we_1\nextra\n`,
      '\nendpoint=we_1\n',
      '',
    ]) {
      const { run } = fakePass({ shows: [shown] });
      expect(await createPassStore('stripe/old', run, dir).read()).toEqual({
        kind: 'locked',
      });
    }
  });

  it('fails when pass cannot store the secret or gives back something else', async () => {
    const refuses: PassRun = () => Promise.resolve({ status: 1, stdout: '' });
    await expect(
      createPassStore('e', refuses, dir).save({ endpointId: 'we_1', secret }),
    ).rejects.toThrow('pass insert exited 1');
    const garbled = fakePass({ shows: ['other'] });
    await expect(
      createPassStore('e', garbled.run, dir).save({
        endpointId: 'we_1',
        secret,
      }),
    ).rejects.toThrow('did not give back');
  });

  it('prints one command that pipes the secret to the Worker', () => {
    expect(
      workerSecretCommand('stripe/workshop/sandbox-webhook-secret', false),
    ).toBe(
      'pass show stripe/workshop/sandbox-webhook-secret | head -n 1 | npx wrangler preview base-config secret put STRIPE_WEBHOOK_SECRET',
    );
    expect(
      workerSecretCommand('stripe/workshop/live-webhook-secret', true),
    ).toBe(
      'pass show stripe/workshop/live-webhook-secret | head -n 1 | npx wrangler secret put STRIPE_WEBHOOK_SECRET',
    );
  });
});

describe('the real endpoint gateway', () => {
  const key = fakeKey('rk_test_', 'ENDPOINTKEY1234567890');
  const client = (error: Error) =>
    ({
      webhookEndpoints: {
        list: () => ({ autoPagingToArray: () => Promise.reject(error) }),
        create: () => Promise.reject(error),
      },
    }) as unknown as StripeEndpointClient;

  it('names the call and the permission Stripe says is missing, and hides the key', async () => {
    const error = new Stripe.errors.StripePermissionError({
      message: `The provided key '${key}' does not have the required permissions: webhook_endpoint_write`,
      type: 'invalid_request_error',
      code: 'more_permissions_required',
    });
    const thrown: unknown = await createRealEndpointGateway(key, client(error))
      .createEndpoint(desired)
      .catch((e: unknown) => e);
    expect(thrown).toBeInstanceOf(StripePermissionDenied);
    const { message } = thrown as StripePermissionDenied;
    expect(message).toContain('webhook_endpoint_write');
    expect(message).not.toContain(key);
  });

  it('turns a create reply with no secret into an error', async () => {
    const gateway = createRealEndpointGateway(key, {
      webhookEndpoints: { create: () => Promise.resolve({ id: 'we_1' }) },
    } as unknown as StripeEndpointClient);
    await expect(gateway.createEndpoint(desired)).rejects.toThrow(
      'Stripe did not return a signing secret',
    );
  });

  it('sends the events, the API version and the managed tag on create', async () => {
    let sent: unknown;
    const gateway = createRealEndpointGateway(key, {
      webhookEndpoints: {
        create: (params: unknown) => {
          sent = params;
          return Promise.resolve({ id: 'we_1', secret: 'whsec_x' });
        },
      },
    } as unknown as StripeEndpointClient);
    await gateway.createEndpoint(desired);
    expect(sent).toEqual({
      url: desired.url,
      enabled_events: HANDLED_EVENTS,
      api_version: API_VERSION,
      metadata: { managedBy: 'workshop-sync' },
    });
    expect(gateway.writeCalls).toBe(1);
  });

  it('reads an endpoint as managed only when it carries the sync tag', async () => {
    const page = (metadata: Record<string, string>) => ({
      id: 'we_1',
      url: 'u',
      enabled_events: ['refund.created'],
      api_version: null,
      status: 'enabled',
      metadata,
    });
    const gateway = createRealEndpointGateway(key, {
      webhookEndpoints: {
        list: () => ({
          autoPagingToArray: () =>
            Promise.resolve([page({ managedBy: 'workshop-sync' }), page({})]),
        }),
      },
    } as unknown as StripeEndpointClient);
    const seen = await gateway.listEndpoints();
    expect(seen.map((e) => e.managed)).toEqual([true, false]);
    expect(gateway.writeCalls).toBe(0);
  });

  it('treats deleting an endpoint that is already gone as done, and any other failure as one', async () => {
    const gone = Object.assign(new Error('No such webhook endpoint'), {
      code: 'resource_missing',
    });
    const failing = (error: Error) =>
      createRealEndpointGateway(key, {
        webhookEndpoints: { del: () => Promise.reject(error) },
      } as unknown as StripeEndpointClient);
    await expect(failing(gone).deleteEndpoint('we_1')).resolves.toBeUndefined();
    await expect(
      failing(new Error('boom')).deleteEndpoint('we_1'),
    ).rejects.toThrow('Stripe delete a webhook endpoint failed: boom');
  });
});

const workshopsDir = mkdtempSync(path.join(tmpdir(), 'endpoint-workshops-'));
writeFileSync(
  path.join(workshopsDir, 'one.json'),
  JSON.stringify(workshopInput),
);
const siteFile = siteFileWith({ sandboxUrl: SITE });
const sandbox = {
  STRIPE_SECRET_KEY: fakeKey('rk_test_', 'ENDPOINTRUN1234567890'),
};

async function endpoint(
  argv: string[],
  parts: {
    stripe?: FakeStripe;
    endpoints?: FakeEndpoints;
    store?: MemoryStore;
  } = {},
) {
  const stripe = parts.stripe ?? new FakeStripe();
  const endpoints = parts.endpoints ?? new FakeEndpoints();
  const store = parts.store ?? new MemoryStore();
  const lines: string[] = [];
  const result = await runEndpoint({
    argv,
    env: sandbox,
    siteFile,
    createGateway: () => stripe,
    createEndpointGateway: () => endpoints,
    store,
    out: (line) => lines.push(line),
  });
  return { text: lines.join('\n'), stripe, endpoints, store, result };
}

describe('npm run stripe:endpoint', () => {
  it('a dry run shows the plan and writes nothing at Stripe or in the store', async () => {
    const { text, endpoints, store } = await endpoint([]);
    expect(text).toContain(`+ webhook endpoint  ${desired.url}  (12 events)`);
    expect(endpoints.writeCalls).toBe(0);
    expect(store.record).toBeUndefined();
  });

  it('apply creates the endpoint, stores the secret, prints the one command, and never prints the secret', async () => {
    const { text, endpoints, store } = await endpoint(['--apply']);
    expect(endpoints.held()).toHaveLength(1);
    expect(store.record?.secret).toBe(endpoints.secretOf('we_1'));
    expect(text).toContain(
      'pass show memory/webhook-secret | head -n 1 | npx wrangler preview base-config secret put STRIPE_WEBHOOK_SECRET',
    );
    expect(text).not.toContain(store.record?.secret ?? 'missing');
    expect(text).not.toMatch(/whsec_/);
  });

  it('a second apply makes zero writes', async () => {
    const parts = { endpoints: new FakeEndpoints(), store: new MemoryStore() };
    await endpoint(['--apply'], parts);
    const again = await endpoint(['--apply'], parts);
    expect(again.result.writeCalls).toBe(0);
    expect(again.text).toContain('webhook endpoint in sync');
  });

  it('check reports a missing endpoint as drift, an in-sync one as none, and writes nothing', async () => {
    const parts = { endpoints: new FakeEndpoints(), store: new MemoryStore() };
    await endpoint(['--apply'], parts);
    const clean = await endpoint(['--check'], parts);
    expect(clean.result.drifted).toBe(0);
    const empty = await endpoint(['--check']);
    expect(empty.result.drifted).toBe(1);
    expect(empty.text).toContain(`webhook endpoint ${desired.url} is missing`);
    expect(empty.endpoints.writeCalls).toBe(0);
  });

  it('check reports an endpoint whose stored secret belongs to another one', async () => {
    const endpoints = new FakeEndpoints();
    endpoints.seed({ ...managed(), id: 'we_x' });
    const store = new MemoryStore();
    store.record = { endpointId: 'we_gone', secret: 'whsec_old' };
    const { text, result } = await endpoint(['--check'], { endpoints, store });
    expect(text).toContain('we_x the stored signing secret belongs to we_gone');
    expect(result.drifted).toBe(1);
  });

  it('refuses on a machine with no store or a locked one, names why, and leaves Stripe alone', async () => {
    for (const mode of ['no-store', 'locked'] as const) {
      for (const flag of [[], ['--apply'], ['--check']]) {
        const endpoints = new FakeEndpoints();
        endpoints.seed({ ...managed(), id: 'we_live' });
        const store = new MemoryStore();
        store.mode = mode;
        await expect(endpoint(flag, { endpoints, store })).rejects.toThrow(
          /will not touch the endpoint/,
        );
        expect(endpoints.writeCalls).toBe(0);
        expect(endpoints.held().map((e) => e.id)).toEqual(['we_live']);
      }
    }
  });

  it('reports an endpoint it did not create at the site address beside the managed one, and deletes nothing', async () => {
    const make = () => {
      const endpoints = new FakeEndpoints();
      endpoints.seed({ ...managed(), id: 'we_1' });
      endpoints.seed({ ...managed({ managed: false }), id: 'we_hand' });
      const store = new MemoryStore();
      store.record = { endpointId: 'we_1', secret: endpoints.secretOf('we_1') };
      return { endpoints, store };
    };
    const checked = await endpoint(['--check'], make());
    expect(checked.result.drifted).toBe(1);
    expect(checked.text).toContain(
      `webhook endpoint we_hand also delivers to ${desired.url} and the sync did not create it`,
    );
    for (const flag of [[], ['--apply']]) {
      const parts = make();
      await expect(endpoint(flag, parts)).rejects.toThrow(
        /we_hand already points at .* did not create it, so it will not delete it/,
      );
      expect(parts.endpoints.writeCalls).toBe(0);
      expect(parts.endpoints.held().map((e) => e.id)).toEqual([
        'we_1',
        'we_hand',
      ]);
    }
  });

  it('turns the managed endpoint back on beside a disabled hand-made one, then fails naming the hand-made one', async () => {
    const endpoints = new FakeEndpoints();
    endpoints.seed({ ...managed({ enabled: false }), id: 'we_1' });
    endpoints.seed({
      ...managed({ managed: false, enabled: false }),
      id: 'we_hand',
    });
    const store = new MemoryStore();
    store.record = { endpointId: 'we_1', secret: endpoints.secretOf('we_1') };
    const lines: string[] = [];
    await expect(
      runEndpoint({
        argv: ['--apply'],
        env: sandbox,
        siteFile,
        createGateway: () => new FakeStripe(),
        createEndpointGateway: () => endpoints,
        store,
        out: (line) => lines.push(line),
      }),
    ).rejects.toThrow(/we_hand already points at .* so it will not delete it/);
    expect(
      endpoints.held().map((e) => `${e.id} enabled=${String(e.enabled)}`),
    ).toEqual(['we_1 enabled=true', 'we_hand enabled=false']);
    expect(endpoints.writeCalls).toBe(1);
    expect(lines.join('\n')).toMatch(/we_1 .*enabled \(it was disabled\)/);
  });

  it('counts a hand-made endpoint under another spelling of the address as drift, and deletes nothing', async () => {
    const endpoints = new FakeEndpoints();
    endpoints.seed({ ...managed(), id: 'we_1' });
    endpoints.seed({
      ...managed({
        managed: false,
        url: `${desired.url.replace(HOST, HOST.toUpperCase())}/`,
      }),
      id: 'we_hand',
    });
    endpoints.seed({
      ...managed({ managed: false, url: `${desired.url}?a=1` }),
      id: 'we_hand2',
    });
    const store = new MemoryStore();
    store.record = { endpointId: 'we_1', secret: endpoints.secretOf('we_1') };
    const { text, result } = await endpoint(['--check'], { endpoints, store });
    expect(result.drifted).toBe(2);
    expect(text).toContain('we_hand also delivers');
    expect(text).toContain('we_hand2 also delivers');
    expect(endpoints.writeCalls).toBe(0);
  });

  it('reports the drift of the managed endpoint and the unmanaged one together', async () => {
    const endpoints = new FakeEndpoints();
    endpoints.seed({ ...managed({ enabled: false }), id: 'we_1' });
    endpoints.seed({ ...managed({ managed: false }), id: 'we_hand' });
    const store = new MemoryStore();
    store.record = { endpointId: 'we_1', secret: endpoints.secretOf('we_1') };
    const { text, result } = await endpoint(['--check'], { endpoints, store });
    expect(result.drifted).toBe(2);
    expect(text).toContain('we_hand also delivers');
    expect(text).toContain('we_1 differs in enabled');
  });

  it('refuses a key from another account before any endpoint cal', async () => {
    const endpoints = new FakeEndpoints();
    await expect(
      endpoint(['--apply'], {
        stripe: new FakeStripe('acct_someoneelse'),
        endpoints,
      }),
    ).rejects.toThrow(/acct_someoneelse.*pinned to acct_1Uot77PUNjop5cR2/);
    expect(endpoints.calls).toEqual([]);
  });

  it('exits with the permission Stripe says is missing, for a read and for a write', async () => {
    const reader = new FakeEndpoints();
    reader.listEndpoints = () =>
      Promise.reject(
        new StripePermissionDenied(
          'list webhook endpoints',
          'webhook_endpoint_read',
        ),
      );
    await expect(endpoint([], { endpoints: reader })).rejects.toThrow(
      /webhook_endpoint_read/,
    );
    const writer = new FakeEndpoints();
    writer.denyWrites();
    await expect(endpoint(['--apply'], { endpoints: writer })).rejects.toThrow(
      /webhook_endpoint_write/,
    );
  });
});

describe('npm run stripe:endpoint for the live account, as the go-live job runs it', () => {
  const liveKey = fakeKey('rk_live_', 'ENDPOINTLIVE1234567890');
  const LIVE_SITE = 'https://heels-studio.com';
  const liveRun = async (
    argv: string[],
    savedNote?: (entry: string, live: boolean) => readonly string[],
  ) => {
    const endpoints = new FakeEndpoints();
    const store = new MemoryStore();
    const lines: string[] = [];
    const result = await runEndpoint({
      argv,
      env: { APP_ENV: 'production', STRIPE_SECRET_KEY: liveKey },
      siteFile: siteFileWith({ url: LIVE_SITE }),
      createGateway: () => new FakeStripe('acct_1UotGCBgKkXm2pI9'),
      createEndpointGateway: () => endpoints,
      store,
      out: (line) => lines.push(line),
      ...(savedNote === undefined ? {} : { savedNote }),
    });
    return { text: lines.join('\n'), endpoints, store, result };
  };

  it('applies without a plan digest, because the endpoint command has no plan to name', async () => {
    const { endpoints, store } = await liveRun(['--live', '--apply']);
    expect(endpoints.held().map((held) => held.url)).toEqual([
      `${LIVE_SITE}/api/stripe/webhook`,
    ]);
    expect(store.record?.endpointId).toBe('we_1');
  });

  it('prints the laptop command for the live Worker by default', async () => {
    const { text } = await liveRun(['--live', '--apply']);
    expect(text).toContain(
      'pass show memory/webhook-secret | head -n 1 | npx wrangler secret put STRIPE_WEBHOOK_SECRET',
    );
  });

  it("prints the caller's note in place of the laptop command, and never the secret", async () => {
    const { text, store } = await liveRun(
      ['--live', '--apply'],
      (entry, live) => [`  kept at ${entry} live=${String(live)}`],
    );
    expect(text).toContain('  kept at memory/webhook-secret live=true');
    expect(text).not.toContain('pass show');
    expect(text).not.toContain(store.record?.secret ?? 'missing');
    expect(text).not.toMatch(/whsec_/);
  });

  it('still refuses a live key without --live', async () => {
    await expect(liveRun(['--apply'])).rejects.toThrow(/--live/);
  });
});

describe('npm run stripe:sync and stripe:verify have nothing to do with the endpoint', () => {
  it('never mention it and never ask a store about it', async () => {
    const lines: string[] = [];
    const stripe = new FakeStripe();
    for (const argv of [[], ['--apply'], ['--check']]) {
      await run({
        argv,
        env: sandbox,
        workshopsDir,
        siteFile,
        now: BEFORE,
        createGateway: () => stripe,
        out: (line) => lines.push(line),
      });
    }
    expect(lines.join('\n')).not.toMatch(/endpoint/i);
  });
});
