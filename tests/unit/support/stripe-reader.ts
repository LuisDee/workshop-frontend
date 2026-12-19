import type { StripeEventLike } from '../../../src/record/classify';
import type {
  ListedObject,
  Page,
  StripeRecordReader,
} from '../../../src/record/reconcile';
import { StripePermissionDenied } from '../../../src/stripe/gateway';
import { NOW_S, disputeEvent, refundEvent, sessionEvent } from './record';

export type ListName = 'events' | 'sessions' | 'refunds' | 'disputes';

export const MAX_PAGE = 100;
export const MAX_TYPES = 20;
export const EVENT_RETENTION_S = 30 * 24 * 60 * 60;

/** The key a real Stripe 403 names: events list wants `rak_event_read`. */
const PERMISSION: Record<ListName, string> = {
  events: 'rak_event_read',
  sessions: 'rak_checkout_session_read',
  refunds: 'rak_charge_read',
  disputes: 'rak_dispute_read',
};

export interface StripeWorld {
  events: StripeEventLike[];
  sessions: ListedObject[];
  refunds: ListedObject[];
  disputes: ListedObject[];
}

export const emptyWorld = (): StripeWorld => ({
  events: [],
  sessions: [],
  refunds: [],
  disputes: [],
});

/**
 * A Stripe that refuses what Stripe refuses. A request the real API would
 * answer 400 for is recorded in `violations` and thrown; a test that ends with
 * one fails, even when the code under test swallowed the error.
 */
export class StrictStripe implements StripeRecordReader {
  readonly calls: ListName[] = [];
  readonly violations: string[] = [];
  readonly denied = new Set<ListName>();

  constructor(
    readonly world: StripeWorld,
    private readonly nowS: number = NOW_S,
  ) {}

  private refuse(message: string): never {
    this.violations.push(message);
    throw new Error(`Stripe would answer 400: ${message}`);
  }

  private enter(list: ListName, limit: number): void {
    this.calls.push(list);
    if (this.denied.has(list)) {
      throw new StripePermissionDenied(
        list,
        `The provided key does not have the required permissions for this endpoint. Having any of the following permissions would allow this: ${PERMISSION[list]}`,
      );
    }
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE) {
      this.refuse(
        `limit ${String(limit)} is not between 1 and ${String(MAX_PAGE)}`,
      );
    }
  }

  private page<T extends { id: string; created: number }>(
    all: readonly T[],
    limit: number,
    after: string | undefined,
  ): Page<T> {
    const newestFirst = [...all].sort(
      (a, b) => b.created - a.created || (a.id < b.id ? 1 : -1),
    );
    let start = 0;
    if (after !== undefined) {
      const index = newestFirst.findIndex((item) => item.id === after);
      if (index === -1) this.refuse(`starting_after ${after} is not an object`);
      start = index + 1;
    }
    const items = newestFirst.slice(start, start + limit);
    return { items, hasMore: start + limit < newestFirst.length };
  }

  events(query: {
    types: readonly string[];
    createdGte: number;
    limit: number;
    after?: string | undefined;
  }): Promise<Page<StripeEventLike>> {
    return this.run(() => {
      this.enter('events', query.limit);
      if (query.types.length > MAX_TYPES) {
        this.refuse(
          `types has ${String(query.types.length)} entries, the most is ${String(MAX_TYPES)}`,
        );
      }
      const oldest = Math.max(query.createdGte, this.nowS - EVENT_RETENTION_S);
      const inWindow = this.world.events.filter(
        (event) => event.created >= oldest && query.types.includes(event.type),
      );
      return this.page(inWindow, query.limit, query.after);
    });
  }

  sessions(query: {
    paymentLinkId: string;
    limit: number;
    after?: string | undefined;
  }): Promise<Page<ListedObject>> {
    return this.run(() => {
      this.enter('sessions', query.limit);
      const ours = this.world.sessions.filter(
        (session) =>
          session.payment_link === query.paymentLinkId &&
          session.status === 'complete',
      );
      return this.page(ours, query.limit, query.after);
    });
  }

  refunds(query: {
    createdGte: number;
    limit: number;
    after?: string | undefined;
  }): Promise<Page<ListedObject>> {
    return this.run(() => {
      this.enter('refunds', query.limit);
      const inWindow = this.world.refunds.filter(
        (refund) => refund.created >= query.createdGte,
      );
      return this.page(inWindow, query.limit, query.after);
    });
  }

  disputes(query: {
    createdGte: number;
    limit: number;
    after?: string | undefined;
  }): Promise<Page<ListedObject>> {
    return this.run(() => {
      this.enter('disputes', query.limit);
      const inWindow = this.world.disputes.filter(
        (dispute) => dispute.created >= query.createdGte,
      );
      return this.page(inWindow, query.limit, query.after);
    });
  }

  private run<T>(work: () => T): Promise<T> {
    try {
      return Promise.resolve(work());
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error('?'));
    }
  }
}

/** Stripe holds one object per id: its current state. */
function upsert(list: ListedObject[], object: ListedObject): void {
  const index = list.findIndex((item) => item.id === object.id);
  if (index === -1) list.push(object);
  else list[index] = object;
}

type SessionOptions = Parameters<typeof sessionEvent>[0];
type RefundOptions = Parameters<typeof refundEvent>[0];
type DisputeOptions = Parameters<typeof disputeEvent>[0];

/**
 * Each helper adds the fact to Stripe's world as Stripe holds it (the object
 * in its list, the event in the event list) and returns the event, so a test
 * can also deliver it through the webhook or leave it undelivered.
 * `listedEvent: false` leaves the event out of the list, as an event older
 * than the 30 days Stripe keeps would be.
 */
export function stripeHas(world: StripeWorld) {
  return {
    payment(options: SessionOptions & { listedEvent?: boolean } = {}) {
      const event = sessionEvent(options);
      const object = event.data.object;
      world.sessions.push({
        ...object,
        created: event.created,
        status: 'complete',
      });
      if (options.listedEvent !== false) world.events.push(event);
      return event;
    },
    refund(options: RefundOptions & { listedEvent?: boolean } = {}) {
      const event = refundEvent(options);
      upsert(world.refunds, { ...event.data.object, created: event.created });
      if (options.listedEvent !== false) world.events.push(event);
      return event;
    },
    dispute(options: DisputeOptions & { listedEvent?: boolean } = {}) {
      const event = disputeEvent(options);
      upsert(world.disputes, {
        ...event.data.object,
        created: event.created,
      });
      if (options.listedEvent !== false) world.events.push(event);
      return event;
    },
  };
}
