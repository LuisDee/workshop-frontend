import Stripe from 'stripe';
import { redactKey } from '../env/guard';
import { HANDLED_EVENTS } from '../record/events';
import { StripePermissionDenied } from './gateway';
import { API_VERSION } from './real';

export const ENDPOINT_PATH = '/api/stripe/webhook';
export const ENDPOINT_METADATA = { managedBy: 'workshop-sync' } as const;

export interface DesiredEndpoint {
  readonly url: string;
  readonly enabledEvents: readonly string[];
  readonly apiVersion: string;
  readonly metadata: typeof ENDPOINT_METADATA;
}

export function desiredEndpoint(siteUrl: string): DesiredEndpoint {
  return {
    url: `${siteUrl.replace(/\/+$/, '')}${ENDPOINT_PATH}`,
    enabledEvents: HANDLED_EVENTS,
    apiVersion: API_VERSION,
    metadata: ENDPOINT_METADATA,
  };
}

export interface ObservedEndpoint {
  readonly id: string;
  readonly url: string;
  readonly enabledEvents: readonly string[];
  readonly apiVersion: string | null;
  readonly enabled: boolean;
  readonly managed: boolean;
}

export interface EndpointChanges {
  readonly url?: string;
  readonly enabledEvents?: readonly string[];
  readonly enabled?: true;
}

export type StoreState =
  | { readonly kind: 'no-store' }
  | { readonly kind: 'locked' }
  | { readonly kind: 'entry-missing' }
  | { readonly kind: 'entry-for'; readonly endpointId: string };

export interface StoredSecret {
  readonly endpointId: string;
  readonly secret: string;
}

export interface SecretStore {
  readonly entry: string;
  read(): Promise<StoreState>;
  /** Resolves only once the record reads back exactly as it was given. */
  save(record: StoredSecret): Promise<void>;
}

export type EndpointAction =
  | { readonly kind: 'none' }
  | { readonly kind: 'create' }
  | {
      readonly kind: 'update';
      readonly id: string;
      readonly changes: EndpointChanges;
      readonly remove: readonly string[];
    }
  | {
      readonly kind: 'prune';
      readonly keep: string;
      readonly remove: readonly string[];
    }
  | {
      readonly kind: 'replace';
      readonly remove: readonly string[];
      readonly reason: string;
    }
  | { readonly kind: 'refuse'; readonly message: string }
  | { readonly kind: 'error'; readonly message: string };

/** An endpoint the sync did not create that delivers to the site's webhook route. */
export interface UnmanagedEndpoint {
  readonly id: string;
  readonly url: string;
}

/**
 * What the sync does to the endpoint it owns (`repair`) and what it only
 * reports about endpoints it does not own (`reports`). The two never hide each
 * other: a hand-made endpoint cannot stop the managed one from being repaired.
 */
export interface EndpointPlan {
  readonly repair: EndpointAction;
  readonly reports: readonly UnmanagedEndpoint[];
}

const sameSet = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((item) => b.includes(item));

const REFUSAL = {
  'no-store':
    'this machine has no password store, so it cannot hold a signing secret and will not touch the endpoint',
  locked:
    'the password store entry cannot be read here (locked, or not in the format the sync writes), so the sync will not touch the endpoint',
} as const;

/** A machine that cannot hold the secret refuses, whatever Stripe holds. */
export function refusal(store: StoreState): EndpointAction | undefined {
  return store.kind === 'no-store' || store.kind === 'locked'
    ? { kind: 'refuse', message: REFUSAL[store.kind] }
    : undefined;
}

/**
 * The address a request to `address` reaches: scheme, host and port as the URL
 * parser normalises them, and the path without a trailing slash. A query and a
 * fragment do not change the route. An address that does not parse reaches nothing.
 */
function decodedPath(pathname: string): string {
  let path = pathname;
  for (let round = 0; round < 8; round += 1) {
    let next: string;
    try {
      next = decodeURIComponent(path);
    } catch {
      return path;
    }
    if (next === path) return path;
    path = next;
  }
  return path;
}

function routeOf(address: string): string | undefined {
  try {
    const url = new URL(address);
    return `${url.protocol}//${url.host}${decodedPath(url.pathname).replace(/\/+$/, '')}`;
  } catch {
    return undefined;
  }
}

/** Endpoints the sync did not create that deliver to the site's webhook route, under any spelling. */
function unmanagedAt(
  desired: DesiredEndpoint,
  observed: readonly ObservedEndpoint[],
): UnmanagedEndpoint[] {
  const route = routeOf(desired.url);
  return observed
    .filter(
      (endpoint) =>
        !endpoint.managed &&
        route !== undefined &&
        routeOf(endpoint.url) === route,
    )
    .map(({ id, url }) => ({ id, url }));
}

export function unmanagedMessage(
  desired: DesiredEndpoint,
  reports: readonly UnmanagedEndpoint[],
): string {
  const ids = reports.map((endpoint) => endpoint.id).join(', ');
  return `${ids} already points at ${desired.url} and the sync did not create it, so it will not delete it`;
}

export function planEndpoint(
  desired: DesiredEndpoint,
  observed: readonly ObservedEndpoint[],
  store: StoreState,
  recreate = false,
): EndpointPlan {
  const refused = refusal(store);
  if (refused !== undefined) return { repair: refused, reports: [] };
  const reports = unmanagedAt(desired, observed);
  return {
    repair: planManaged(desired, observed, store, recreate, reports),
    reports,
  };
}

function planManaged(
  desired: DesiredEndpoint,
  observed: readonly ObservedEndpoint[],
  store: StoreState,
  recreate: boolean,
  reports: readonly UnmanagedEndpoint[],
): EndpointAction {
  const managed = observed.filter((endpoint) => endpoint.managed);
  if (managed.length === 0) {
    return reports.length === 0
      ? { kind: 'create' }
      : {
          kind: 'refuse',
          message: `the sync has no endpoint of its own and ${reports.map((endpoint) => endpoint.id).join(', ')} is at ${desired.url} and the sync did not create it, so it will not make a second one. Delete it in the Dashboard, then run this again`,
        };
  }
  const holder =
    store.kind === 'entry-for'
      ? managed.find((endpoint) => endpoint.id === store.endpointId)
      : undefined;
  if (holder === undefined) {
    const held = managed.map((endpoint) => endpoint.id).join(', ');
    const reason =
      store.kind === 'entry-for'
        ? `the stored signing secret belongs to ${store.endpointId}, which Stripe does not hold`
        : 'its signing secret is not stored';
    if (!recreate) {
      return {
        kind: 'refuse',
        message: `Stripe holds ${held} but ${reason}. This machine may be behind another one, so it will not replace the endpoint the Worker verifies against. Run stripe:endpoint --apply --recreate to make a new endpoint and secret and then delete the old one`,
      };
    }
    return {
      kind: 'replace',
      remove: managed.map((endpoint) => endpoint.id),
      reason,
    };
  }
  if (holder.apiVersion !== null && holder.apiVersion !== desired.apiVersion) {
    return {
      kind: 'error',
      message: `${holder.id} uses API version ${holder.apiVersion}, which Stripe cannot change; delete it and run the sync again`,
    };
  }
  const remove = managed
    .filter((endpoint) => endpoint.id !== holder.id)
    .map((endpoint) => endpoint.id);
  const changes: {
    url?: string;
    enabledEvents?: readonly string[];
    enabled?: true;
  } = {};
  if (holder.url !== desired.url) changes.url = desired.url;
  if (!sameSet(holder.enabledEvents, desired.enabledEvents)) {
    changes.enabledEvents = desired.enabledEvents;
  }
  if (!holder.enabled) changes.enabled = true;
  if (Object.keys(changes).length > 0) {
    return { kind: 'update', id: holder.id, changes, remove };
  }
  return remove.length === 0
    ? { kind: 'none' }
    : { kind: 'prune', keep: holder.id, remove };
}

export interface EndpointGateway {
  readonly writeCalls: number;
  listEndpoints(): Promise<ObservedEndpoint[]>;
  /** Stripe returns the signing secret on create and never again. */
  createEndpoint(
    desired: DesiredEndpoint,
  ): Promise<{ id: string; secret: string }>;
  updateEndpoint(id: string, changes: EndpointChanges): Promise<void>;
  /** Deleting an endpoint that is already gone succeeds. */
  deleteEndpoint(id: string): Promise<void>;
}

export interface EndpointResult {
  readonly action: EndpointAction;
  readonly secretSaved: boolean;
  /** Hand-made endpoints at the address, left alone. The caller fails the run on them. */
  readonly reports: readonly UnmanagedEndpoint[];
}

export async function syncEndpoint(
  gateway: EndpointGateway,
  store: SecretStore,
  desired: DesiredEndpoint,
  recreate = false,
): Promise<EndpointResult> {
  const state = await store.read();
  const refused = refusal(state);
  const { repair: action, reports } =
    refused === undefined
      ? planEndpoint(desired, await gateway.listEndpoints(), state, recreate)
      : { repair: refused, reports: [] };
  switch (action.kind) {
    case 'none':
      return { action, secretSaved: false, reports };
    case 'refuse':
    case 'error':
      throw new Error(action.message);
    case 'update':
      await gateway.updateEndpoint(action.id, action.changes);
      await deleteAll(gateway, action.remove);
      return { action, secretSaved: false, reports };
    case 'prune':
      await deleteAll(gateway, action.remove);
      return { action, secretSaved: false, reports };
    case 'create':
      await createAndStore(gateway, store, desired);
      return { action, secretSaved: true, reports };
    case 'replace':
      await createAndStore(gateway, store, desired);
      await deleteAll(gateway, action.remove);
      return { action, secretSaved: true, reports };
  }
}

async function deleteAll(
  gateway: EndpointGateway,
  ids: readonly string[],
): Promise<void> {
  for (const id of ids) await gateway.deleteEndpoint(id);
}

async function createAndStore(
  gateway: EndpointGateway,
  store: SecretStore,
  desired: DesiredEndpoint,
): Promise<void> {
  const { id, secret } = await gateway.createEndpoint(desired);
  try {
    await store.save({ endpointId: id, secret });
  } catch (error) {
    throw new Error(
      `created ${id} but could not store its signing secret; no other endpoint was touched, so run stripe:endpoint again`,
      { cause: error },
    );
  }
}

export function driftOfEndpoint(
  desired: DesiredEndpoint,
  observed: readonly ObservedEndpoint[],
  store: StoreState,
): string[] {
  const { repair, reports } = planEndpoint(desired, observed, store, true);
  return [
    ...reports.map(
      (endpoint) =>
        `webhook endpoint ${endpoint.id} also delivers to ${desired.url} and the sync did not create it`,
    ),
    ...driftOfRepair(desired, repair),
  ];
}

function driftOfRepair(
  desired: DesiredEndpoint,
  action: EndpointAction,
): string[] {
  switch (action.kind) {
    case 'none':
      return [];
    case 'create':
      return [`webhook endpoint ${desired.url} is missing`];
    case 'replace':
      return [`webhook endpoint ${action.remove.join(', ')} ${action.reason}`];
    case 'prune':
      return [`webhook endpoint ${action.remove.join(', ')} is a duplicate`];
    case 'refuse':
    case 'error':
      return [`webhook endpoint: ${action.message}`];
    case 'update':
      return [
        ...Object.keys(action.changes).map(
          (field) => `webhook endpoint ${action.id} differs in ${field}`,
        ),
        ...action.remove.map((id) => `webhook endpoint ${id} is a duplicate`),
      ];
  }
}

export function workerSecretCommand(entry: string, live: boolean): string {
  const put = live
    ? 'npx wrangler secret put'
    : 'npx wrangler preview base-config secret put';
  return `pass show ${entry} | head -n 1 | ${put} STRIPE_WEBHOOK_SECRET`;
}

export function renderEndpoint(
  action: EndpointAction,
  desired: DesiredEndpoint,
): string {
  switch (action.kind) {
    case 'none':
      return `webhook endpoint in sync  ${desired.url}`;
    case 'create':
      return `+ webhook endpoint  ${desired.url}  (${String(desired.enabledEvents.length)} events)`;
    case 'replace':
      return `~ webhook endpoint  ${action.remove.join(', ')} is replaced because ${action.reason}`;
    case 'prune':
      return `- webhook endpoint  ${action.remove.join(', ')} (a duplicate; ${action.keep} is kept)`;
    case 'update':
      return `~ webhook endpoint  ${action.id}  ${Object.keys(action.changes).join(', ')}${action.changes.enabled === undefined ? '' : ' (it was disabled)'}${action.remove.length === 0 ? '' : `; removes duplicate ${action.remove.join(', ')}`}`;
    case 'refuse':
    case 'error':
      return `! webhook endpoint  ${action.message}`;
  }
}

export type StripeEndpointClient = Pick<Stripe, 'webhookEndpoints'>;

const failure = (message: string) => new Error(message);

function errorCode(error: unknown): unknown {
  return typeof error === 'object' && error !== null && 'code' in error
    ? error.code
    : undefined;
}

export function createRealEndpointGateway(
  key: string,
  client: StripeEndpointClient,
): EndpointGateway & { writeCalls: number } {
  const redact = (text: string) => text.replaceAll(key, redactKey(key));

  async function call<T>(name: string, fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      if (error instanceof StripePermissionDenied) throw error;
      const message = redact(
        error instanceof Error ? error.message : String(error),
      );
      if (
        error instanceof Stripe.errors.StripePermissionError ||
        errorCode(error) === 'more_permissions_required'
      ) {
        throw new StripePermissionDenied(name, message);
      }
      throw failure(`Stripe ${name} failed: ${message}`);
    }
  }

  const gateway = {
    writeCalls: 0,
    listEndpoints: () =>
      call('list webhook endpoints', async () => {
        const all = await client.webhookEndpoints
          .list({ limit: 100 })
          .autoPagingToArray({ limit: 10_000 });
        return all.map((endpoint): ObservedEndpoint => ({
          id: endpoint.id,
          url: endpoint.url,
          enabledEvents: endpoint.enabled_events,
          apiVersion: endpoint.api_version,
          enabled: endpoint.status === 'enabled',
          managed: endpoint.metadata.managedBy === ENDPOINT_METADATA.managedBy,
        }));
      }),
    createEndpoint: (desired: DesiredEndpoint) =>
      call('create a webhook endpoint', async () => {
        gateway.writeCalls += 1;
        const created = await client.webhookEndpoints.create({
          url: desired.url,
          enabled_events: [
            ...desired.enabledEvents,
          ] as Stripe.WebhookEndpointCreateParams.EnabledEvent[],
          api_version:
            desired.apiVersion as Stripe.WebhookEndpointCreateParams.ApiVersion,
          metadata: { ...desired.metadata },
        });
        if (created.secret === undefined) {
          throw new Error('Stripe did not return a signing secret');
        }
        return { id: created.id, secret: created.secret };
      }),
    updateEndpoint: (id: string, changes: EndpointChanges) =>
      call('update a webhook endpoint', async () => {
        gateway.writeCalls += 1;
        await client.webhookEndpoints.update(id, {
          ...(changes.url === undefined ? {} : { url: changes.url }),
          ...(changes.enabledEvents === undefined
            ? {}
            : {
                enabled_events: [
                  ...changes.enabledEvents,
                ] as Stripe.WebhookEndpointUpdateParams.EnabledEvent[],
              }),
          ...(changes.enabled === undefined ? {} : { disabled: false }),
        });
      }),
    deleteEndpoint: (id: string) =>
      call('delete a webhook endpoint', async () => {
        gateway.writeCalls += 1;
        try {
          await client.webhookEndpoints.del(id);
        } catch (error) {
          if (errorCode(error) !== 'resource_missing') throw error;
        }
      }),
  };
  return gateway;
}
