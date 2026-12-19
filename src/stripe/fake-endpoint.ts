import { StripePermissionDenied } from './gateway';
import type {
  DesiredEndpoint,
  EndpointChanges,
  EndpointGateway,
  ObservedEndpoint,
  SecretSink,
} from './webhook-endpoint';

interface Stored extends ObservedEndpoint {
  readonly secret: string;
}

/** Stripe's webhook endpoints as far as the sync depends on them: the secret appears once, at creation, and the API version never changes. */
export class FakeEndpoints implements EndpointGateway {
  writeCalls = 0;
  readonly calls: string[] = [];
  private readonly endpoints = new Map<string, Stored>();
  private serial = 0;
  private writesLeft = Infinity;
  private denied = false;

  /** The next write after `writes` more writes throws, as a crashed process would. */
  crashAfter(writes: number): void {
    this.writesLeft = writes;
  }

  denyWrites(): void {
    this.denied = true;
  }

  /** What Stripe holds, for assertions. The secret is deliberately not in it. */
  held(): ObservedEndpoint[] {
    return [...this.endpoints.values()].map((endpoint) => ({
      id: endpoint.id,
      url: endpoint.url,
      enabledEvents: endpoint.enabledEvents,
      apiVersion: endpoint.apiVersion,
      enabled: endpoint.enabled,
      managed: endpoint.managed,
    }));
  }

  secretOf(id: string): string {
    const found = this.endpoints.get(id);
    if (found === undefined) throw new Error(`fake: no endpoint ${id}`);
    return found.secret;
  }

  /** An endpoint made by hand in the Dashboard, which the sync did not create. */
  seed(endpoint: Omit<ObservedEndpoint, 'id'> & { id?: string }): string {
    this.serial += 1;
    const id = endpoint.id ?? `we_seed_${String(this.serial)}`;
    this.endpoints.set(id, { ...endpoint, id, secret: `whsec_seed${id}` });
    return id;
  }

  private write(name: string): void {
    this.calls.push(name);
    if (this.denied) {
      throw new StripePermissionDenied(name, 'webhook_endpoint_write');
    }
    if (this.writesLeft <= 0) throw new Error('fake: the process crashed');
    this.writesLeft -= 1;
    this.writeCalls += 1;
  }

  listEndpoints(): Promise<ObservedEndpoint[]> {
    this.calls.push('list');
    return Promise.resolve(this.held());
  }

  createEndpoint(
    desired: DesiredEndpoint,
  ): Promise<{ id: string; secret: string }> {
    this.write('create');
    if (!/^https?:\/\/[^\s/]+\//.test(desired.url)) {
      return Promise.reject(new Error(`fake: invalid url ${desired.url}`));
    }
    if (desired.enabledEvents.length === 0) {
      return Promise.reject(new Error('fake: enabled_events is empty'));
    }
    this.serial += 1;
    const id = `we_${String(this.serial)}`;
    const secret = `whsec_${id}Secret`;
    this.endpoints.set(id, {
      id,
      url: desired.url,
      enabledEvents: [...desired.enabledEvents],
      apiVersion: desired.apiVersion,
      enabled: true,
      managed: true,
      secret,
    });
    return Promise.resolve({ id, secret });
  }

  updateEndpoint(id: string, changes: EndpointChanges): Promise<void> {
    this.write('update');
    const found = this.endpoints.get(id);
    if (found === undefined) {
      return Promise.reject(new Error(`fake: no endpoint ${id}`));
    }
    this.endpoints.set(id, {
      ...found,
      url: changes.url ?? found.url,
      enabledEvents: changes.enabledEvents ?? found.enabledEvents,
      enabled: changes.enabled ?? found.enabled,
    });
    return Promise.resolve();
  }

  deleteEndpoint(id: string): Promise<void> {
    this.write('delete');
    if (!this.endpoints.delete(id)) {
      return Promise.reject(new Error(`fake: no endpoint ${id}`));
    }
    return Promise.resolve();
  }
}

/** A sink that remembers the secret, and can fail the way a locked password store does. */
export class MemorySink implements SecretSink {
  readonly entry = 'memory/webhook-secret';
  secret: string | undefined;
  failNextSave = false;
  saves = 0;

  has(): Promise<boolean> {
    return Promise.resolve(this.secret !== undefined);
  }

  save(secret: string): Promise<void> {
    if (this.failNextSave) {
      this.failNextSave = false;
      return Promise.reject(new Error('the password store is locked'));
    }
    this.saves += 1;
    this.secret = secret;
    return Promise.resolve();
  }
}
