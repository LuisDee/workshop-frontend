import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Stripe from 'stripe';
import { describe, expect, it } from 'vitest';
import { run } from '../../src/stripe/cli';
import { FakeStripe } from '../../src/stripe/fake';
import { FakeEndpoints, MemorySink } from '../../src/stripe/fake-endpoint';
import { StripePermissionDenied } from '../../src/stripe/gateway';
import { createPassSink } from '../../src/stripe/pass-sink';
import { HANDLED_EVENTS } from '../../src/record/events';
import { API_VERSION } from '../../src/stripe/real';
import {
  createRealEndpointGateway,
  desiredEndpoint,
  planEndpoint,
  syncEndpoint,
  workerSecretCommand,
  type EndpointAction,
  type ObservedEndpoint,
  type StripeEndpointClient,
} from '../../src/stripe/webhook-endpoint';
import { BEFORE, siteFileWith, workshopInput } from './stripe-support';
import { fakeKey } from './fake-keys';

const SITE = 'https://sandbox.workers.example';
const desired = desiredEndpoint(SITE);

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

describe('what the sync does about the endpoint', () => {
  const none: EndpointAction = { kind: 'none' };
  const table: [string, ObservedEndpoint[], boolean, EndpointAction][] = [
    ['there is none', [], true, { kind: 'create' }],
    ['it matches and its secret is stored', [managed()], true, none],
    [
      'it matches but no secret is stored',
      [managed()],
      false,
      {
        kind: 'recreate',
        id: 'we_1',
        reason: 'its signing secret is not stored',
      },
    ],
    [
      'it lists an event too few',
      [managed({ enabledEvents: HANDLED_EVENTS.slice(1) })],
      true,
      {
        kind: 'update',
        id: 'we_1',
        changes: { enabledEvents: HANDLED_EVENTS },
      },
    ],
    [
      'it lists an extra event',
      [managed({ enabledEvents: [...HANDLED_EVENTS, 'customer.created'] })],
      true,
      {
        kind: 'update',
        id: 'we_1',
        changes: { enabledEvents: HANDLED_EVENTS },
      },
    ],
    [
      'it lists the events in another order',
      [managed({ enabledEvents: [...HANDLED_EVENTS].reverse() })],
      true,
      none,
    ],
    [
      'it points at an old address',
      [managed({ url: 'https://old.example/api/stripe/webhook' })],
      true,
      { kind: 'update', id: 'we_1', changes: { url: desired.url } },
    ],
    [
      'it is disabled',
      [managed({ enabled: false })],
      true,
      { kind: 'update', id: 'we_1', changes: { enabled: true } },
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
      true,
      none,
    ],
    [
      'two are managed',
      [managed(), managed({ id: 'we_2' })],
      true,
      { kind: 'error', message: 'more than one managed endpoint' },
    ],
    [
      'one made by hand already takes the address',
      [managed({ id: 'we_hand', managed: false })],
      true,
      {
        kind: 'error',
        message: `we_hand already points at ${desired.url} and the sync did not create it`,
      },
    ],
    [
      'it uses another API version',
      [managed({ apiVersion: '2020-01-01' })],
      true,
      {
        kind: 'error',
        message: `we_1 uses API version 2020-01-01, which Stripe cannot change; delete it and run the sync again`,
      },
    ],
  ];

  it.each(table)('when %s', (_name, observed, stored, expected) => {
    expect(planEndpoint(desired, observed, stored)).toEqual(expected);
  });
});

describe('the sync makes the endpoint and keeps its secret', () => {
  it('creates it, stores the secret Stripe returned, and a second run writes nothing', async () => {
    const stripe = new FakeEndpoints();
    const sink = new MemorySink();
    const first = await syncEndpoint(stripe, sink, desired);
    expect(first).toMatchObject({
      action: { kind: 'create' },
      secretSaved: true,
    });
    expect(sink.secret).toBe(stripe.secretOf('we_1'));
    const writes = stripe.writeCalls;
    const second = await syncEndpoint(stripe, sink, desired);
    expect(second).toEqual({ action: { kind: 'none' }, secretSaved: false });
    expect(stripe.writeCalls).toBe(writes);
    expect(stripe.held()).toHaveLength(1);
  });

  it('repairs a drifted event list in place, and the secret stays', async () => {
    const stripe = new FakeEndpoints();
    const sink = new MemorySink();
    await syncEndpoint(stripe, sink, desired);
    const before = sink.secret;
    await stripe.updateEndpoint('we_1', { enabledEvents: ['refund.created'] });
    const result = await syncEndpoint(stripe, sink, desired);
    expect(result.action.kind).toBe('update');
    expect(stripe.held()[0]?.enabledEvents).toEqual(HANDLED_EVENTS);
    expect(sink.secret).toBe(before);
  });

  it('turns a disabled endpoint back on', async () => {
    const stripe = new FakeEndpoints();
    const sink = new MemorySink();
    sink.secret = 'kept';
    stripe.seed({ ...managed({ enabled: false }), id: 'we_off' });
    await syncEndpoint(stripe, sink, desired);
    expect(stripe.held()[0]?.enabled).toBe(true);
  });

  it('crash after create, before the secret is stored: the next run replaces the endpoint and the secret is not lost', async () => {
    const stripe = new FakeEndpoints();
    const sink = new MemorySink();
    sink.failNextSave = true;
    await expect(syncEndpoint(stripe, sink, desired)).rejects.toThrow(
      /created we_1 but could not store its signing secret/,
    );
    expect(sink.secret).toBeUndefined();
    const again = await syncEndpoint(stripe, sink, desired);
    expect(again.action).toMatchObject({ kind: 'recreate', id: 'we_1' });
    expect(stripe.held().map((e) => e.id)).toEqual(['we_2']);
    expect(sink.secret).toBe(stripe.secretOf('we_2'));
  });

  it('crash between the delete and the create of a replacement: the next run creates it', async () => {
    const stripe = new FakeEndpoints();
    const sink = new MemorySink();
    stripe.seed({ ...managed(), id: 'we_old' });
    stripe.crashAfter(1);
    await expect(syncEndpoint(stripe, sink, desired)).rejects.toThrow(
      /crashed/,
    );
    expect(stripe.held()).toEqual([]);
    stripe.crashAfter(Infinity);
    await syncEndpoint(stripe, sink, desired);
    expect(stripe.held()).toHaveLength(1);
    expect(sink.secret).toBe(stripe.secretOf('we_2'));
  });

  it('refuses two managed endpoints without writing', async () => {
    const stripe = new FakeEndpoints();
    stripe.seed({ ...managed(), id: 'we_a' });
    stripe.seed({ ...managed(), id: 'we_b' });
    await expect(
      syncEndpoint(stripe, new MemorySink(), desired),
    ).rejects.toThrow('more than one managed endpoint');
    expect(stripe.writeCalls).toBe(0);
  });
});

describe('the pass sink', () => {
  it('puts the secret on stdin and never in an argument', async () => {
    const calls: { args: readonly string[]; stdin: string | undefined }[] = [];
    const secret = fakeKey('whsec_', 'neverInArgv12345');
    const sink = createPassSink('stripe/workshop/test', (args, stdin) => {
      calls.push({ args, stdin });
      return Promise.resolve(0);
    });
    await sink.save(secret);
    expect(calls).toEqual([
      {
        args: ['insert', '--multiline', '--force', 'stripe/workshop/test'],
        stdin: secret,
      },
    ]);
    expect(JSON.stringify(calls.map((c) => c.args))).not.toContain(secret);
  });

  it('reports a stored secret only when the entry exists and decrypts', async () => {
    const has = (status: number, exists: boolean) =>
      createPassSink(
        'e',
        () => Promise.resolve(status),
        () => exists,
      ).has();
    expect(await has(0, true)).toBe(true);
    expect(await has(1, false)).toBe(false);
  });

  it('refuses to call a secret missing when pass has it but cannot decrypt it', async () => {
    const sink = createPassSink(
      'e',
      () => Promise.resolve(2),
      () => true,
    );
    await expect(sink.has()).rejects.toThrow('could not decrypt');
  });

  it('fails when pass cannot store the secret', async () => {
    await expect(
      createPassSink('e', () => Promise.resolve(1)).save('x'),
    ).rejects.toThrow('pass insert exited 1');
  });

  it('prints one command that pipes the secret to the Worker', () => {
    expect(workerSecretCommand('stripe/workshop/sandbox-webhook-secret')).toBe(
      'pass show stripe/workshop/sandbox-webhook-secret | npx wrangler secret put STRIPE_WEBHOOK_SECRET',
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

async function sync(
  argv: string[],
  parts: {
    stripe?: FakeStripe;
    endpoints?: FakeEndpoints;
    sink?: MemorySink;
  } = {},
) {
  const stripe = parts.stripe ?? new FakeStripe();
  const endpoints = parts.endpoints ?? new FakeEndpoints();
  const sink = parts.sink ?? new MemorySink();
  const lines: string[] = [];
  const result = await run({
    argv,
    env: sandbox,
    workshopsDir,
    siteFile,
    now: BEFORE,
    createGateway: () => stripe,
    endpoint: { createGateway: () => endpoints, sink },
    out: (line) => lines.push(line),
  });
  return { text: lines.join('\n'), stripe, endpoints, sink, result };
}

describe('stripe:sync with the webhook endpoint', () => {
  it('a dry run shows the plan and writes nothing at Stripe', async () => {
    const { text, endpoints, sink } = await sync([]);
    expect(text).toContain(`+ webhook endpoint  ${desired.url}  (12 events)`);
    expect(endpoints.writeCalls).toBe(0);
    expect(sink.secret).toBeUndefined();
  });

  it('apply creates the endpoint, stores the secret, prints the one command, and never prints the secret', async () => {
    const { text, endpoints, sink } = await sync(['--apply']);
    expect(endpoints.held()).toHaveLength(1);
    expect(sink.secret).toBe(endpoints.secretOf('we_1'));
    expect(text).toContain(
      'pass show memory/webhook-secret | npx wrangler secret put STRIPE_WEBHOOK_SECRET',
    );
    expect(text).not.toContain(sink.secret);
    expect(text).not.toMatch(/whsec_/);
  });

  it('a second apply makes zero writes at Stripe, links and endpoint alike', async () => {
    const parts = {
      stripe: new FakeStripe(),
      endpoints: new FakeEndpoints(),
      sink: new MemorySink(),
    };
    await sync(['--apply'], parts);
    const again = await sync(['--apply'], parts);
    expect(again.result.writeCalls).toBe(0);
    expect(again.text).toContain('webhook endpoint in sync');
  });

  it('verify reports a missing endpoint as drift, and an in-sync one as none', async () => {
    const parts = {
      stripe: new FakeStripe(),
      endpoints: new FakeEndpoints(),
      sink: new MemorySink(),
    };
    await sync(['--apply'], parts);
    const clean = await sync(['--check'], parts);
    expect(clean.result.drifted).toBe(0);
    const empty = await sync(['--check'], {
      stripe: parts.stripe,
      sink: new MemorySink(),
    });
    expect(empty.result.drifted).toBeGreaterThan(0);
    expect(empty.text).toContain(`webhook endpoint ${desired.url} is missing`);
    expect(empty.endpoints.writeCalls).toBe(0);
  });

  it('verify reports an endpoint whose secret was never stored', async () => {
    const endpoints = new FakeEndpoints();
    endpoints.seed({ ...managed(), id: 'we_x' });
    const { text, result } = await sync(['--check'], {
      stripe: await applied(),
      endpoints,
    });
    expect(text).toContain('we_x its signing secret is not stored');
    expect(result.drifted).toBe(1);
  });

  it('refuses a key from another account before any endpoint call', async () => {
    const endpoints = new FakeEndpoints();
    await expect(
      sync(['--apply'], {
        stripe: new FakeStripe('acct_someoneelse'),
        endpoints,
      }),
    ).rejects.toThrow(/acct_someoneelse.*pinned to acct_1UlmcvDGJ9tJxXeB/);
    expect(endpoints.calls).toEqual([]);
  });

  it('stops with the permission Stripe says is missing', async () => {
    const endpoints = new FakeEndpoints();
    endpoints.denyWrites();
    await expect(sync(['--apply'], { endpoints })).rejects.toThrow(
      /webhook_endpoint_write/,
    );
  });

  it('runs without an endpoint when none is given, as before', async () => {
    const lines: string[] = [];
    await run({
      argv: [],
      env: sandbox,
      workshopsDir,
      siteFile,
      now: BEFORE,
      createGateway: () => new FakeStripe(),
      out: (line) => lines.push(line),
    });
    expect(lines.join('\n')).not.toContain('webhook endpoint');
  });
});

async function applied(): Promise<FakeStripe> {
  const stripe = new FakeStripe();
  await sync(['--apply'], { stripe });
  return stripe;
}
