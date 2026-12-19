import { StripePermissionDenied } from './gateway';
import type {
  DesiredEndpoint,
  EndpointChanges,
  EndpointGateway,
  ObservedEndpoint,
  SecretStore,
  StoredSecret,
  StoreState,
} from './webhook-endpoint';

/** Every write at Stripe and at the store spends one; at zero the process "crashes". */
export class WriteBudget {
  left = Infinity;
  spent = 0;

  spend(): void {
    if (this.left <= 0) throw new Error('fake: the process crashed');
    this.left -= 1;
    this.spent += 1;
  }
}

interface Stored extends ObservedEndpoint {
  readonly secret: string;
}

export class FakeEndpoints implements EndpointGateway {
  writeCalls = 0;
  readonly calls: string[] = [];
  private readonly endpoints = new Map<string, Stored>();
  private serial = 0;
  private denied = false;

  constructor(private readonly budget: WriteBudget = new WriteBudget()) {}

  denyWrites(): void {
    this.denied = true;
  }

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
    this.budget.spend();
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
    this.endpoints.delete(id);
    return Promise.resolve();
  }
}

export class MemoryStore implements SecretStore {
  readonly entry = 'memory/webhook-secret';
  record: StoredSecret | undefined;
  mode: 'ok' | 'no-store' | 'locked' = 'ok';
  failNextSave = false;
  saves = 0;

  constructor(private readonly budget: WriteBudget = new WriteBudget()) {}

  read(): Promise<StoreState> {
    if (this.mode !== 'ok') return Promise.resolve({ kind: this.mode });
    return Promise.resolve(
      this.record === undefined
        ? { kind: 'entry-missing' }
        : { kind: 'entry-for', endpointId: this.record.endpointId },
    );
  }

  save(record: StoredSecret): Promise<void> {
    this.budget.spend();
    if (this.failNextSave) {
      this.failNextSave = false;
      return Promise.reject(new Error('the password store is locked'));
    }
    this.saves += 1;
    this.record = record;
    return Promise.resolve();
  }
}
