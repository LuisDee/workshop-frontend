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

export type EndpointAction =
  | { readonly kind: 'none' }
  | { readonly kind: 'create' }
  | {
      readonly kind: 'update';
      readonly id: string;
      readonly changes: EndpointChanges;
    }
  | { readonly kind: 'recreate'; readonly id: string; readonly reason: string }
  | { readonly kind: 'error'; readonly message: string };

const sameSet = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((item) => b.includes(item));

/**
 * What to do about the endpoint. `secretStored` says whether the sink already holds a signing secret,
 * which Stripe shows only when it creates an endpoint. An endpoint whose secret was lost is replaced.
 */
export function planEndpoint(
  desired: DesiredEndpoint,
  observed: readonly ObservedEndpoint[],
  secretStored: boolean,
): EndpointAction {
  const managed = observed.filter((endpoint) => endpoint.managed);
  if (managed.length > 1) {
    return { kind: 'error', message: 'more than one managed endpoint' };
  }
  const [endpoint] = managed;
  if (endpoint === undefined) {
    const squatter = observed.find((other) => other.url === desired.url);
    if (squatter !== undefined) {
      return {
        kind: 'error',
        message: `${squatter.id} already points at ${desired.url} and the sync did not create it`,
      };
    }
    return { kind: 'create' };
  }
  if (
    endpoint.apiVersion !== null &&
    endpoint.apiVersion !== desired.apiVersion
  ) {
    return {
      kind: 'error',
      message: `${endpoint.id} uses API version ${endpoint.apiVersion}, which Stripe cannot change; delete it and run the sync again`,
    };
  }
  if (!secretStored) {
    return {
      kind: 'recreate',
      id: endpoint.id,
      reason: 'its signing secret is not stored',
    };
  }
  const changes: {
    url?: string;
    enabledEvents?: readonly string[];
    enabled?: true;
  } = {};
  if (endpoint.url !== desired.url) changes.url = desired.url;
  if (!sameSet(endpoint.enabledEvents, desired.enabledEvents)) {
    changes.enabledEvents = desired.enabledEvents;
  }
  if (!endpoint.enabled) changes.enabled = true;
  return Object.keys(changes).length === 0
    ? { kind: 'none' }
    : { kind: 'update', id: endpoint.id, changes };
}

export interface EndpointGateway {
  readonly writeCalls: number;
  listEndpoints(): Promise<ObservedEndpoint[]>;
  /** Stripe returns the signing secret on create and never again. */
  createEndpoint(
    desired: DesiredEndpoint,
  ): Promise<{ id: string; secret: string }>;
  updateEndpoint(id: string, changes: EndpointChanges): Promise<void>;
  deleteEndpoint(id: string): Promise<void>;
}

/** Where a signing secret goes. The sync never sees it again, and never prints it. */
export interface SecretSink {
  /** Names where the secret is kept, for the owner's instructions. */
  readonly entry: string;
  has(): Promise<boolean>;
  save(secret: string): Promise<void>;
}

export interface EndpointResult {
  readonly action: EndpointAction;
  /** True when a new signing secret reached the sink and the Worker needs it. */
  readonly secretSaved: boolean;
}

export async function syncEndpoint(
  gateway: EndpointGateway,
  sink: SecretSink,
  desired: DesiredEndpoint,
): Promise<EndpointResult> {
  const action = planEndpoint(
    desired,
    await gateway.listEndpoints(),
    await sink.has(),
  );
  switch (action.kind) {
    case 'none':
      return { action, secretSaved: false };
    case 'error':
      throw new Error(action.message);
    case 'update':
      await gateway.updateEndpoint(action.id, action.changes);
      return { action, secretSaved: false };
    case 'recreate':
      await gateway.deleteEndpoint(action.id);
      await createAndStore(gateway, sink, desired);
      return { action, secretSaved: true };
    case 'create':
      await createAndStore(gateway, sink, desired);
      return { action, secretSaved: true };
  }
}

async function createAndStore(
  gateway: EndpointGateway,
  sink: SecretSink,
  desired: DesiredEndpoint,
): Promise<void> {
  const { id, secret } = await gateway.createEndpoint(desired);
  try {
    await sink.save(secret);
  } catch (error) {
    throw new Error(
      `created ${id} but could not store its signing secret; run the sync again and it will replace ${id}`,
      { cause: error },
    );
  }
}

export function driftOfEndpoint(
  desired: DesiredEndpoint,
  observed: readonly ObservedEndpoint[],
  secretStored: boolean,
): string[] {
  const action = planEndpoint(desired, observed, secretStored);
  switch (action.kind) {
    case 'none':
      return [];
    case 'create':
      return [`webhook endpoint ${desired.url} is missing`];
    case 'recreate':
      return [`webhook endpoint ${action.id} ${action.reason}`];
    case 'error':
      return [`webhook endpoint: ${action.message}`];
    case 'update':
      return Object.keys(action.changes).map(
        (field) => `webhook endpoint ${action.id} differs in ${field}`,
      );
  }
}

/** The one command that puts the stored secret on the Worker. The secret travels on a pipe, never in an argument or the terminal. */
export function workerSecretCommand(entry: string): string {
  return `pass show ${entry} | npx wrangler secret put STRIPE_WEBHOOK_SECRET`;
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
    case 'recreate':
      return `~ webhook endpoint  ${action.id} is replaced because ${action.reason}`;
    case 'update':
      return `~ webhook endpoint  ${action.id}  ${Object.keys(action.changes).join(', ')}`;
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
        await client.webhookEndpoints.del(id);
      }),
  };
  return gateway;
}
