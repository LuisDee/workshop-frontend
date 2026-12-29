import { StripePermissionDenied } from '../stripe/gateway';
import { classify, type StripeEventLike } from './classify';
import { isTestBooking, ledgerView, type WorkshopScope } from './derive';
import { CUSTOMER_EVENTS, MONEY_EVENTS } from './events';
import { recordEvent } from './ingest';
import type { Ledger } from './ledger';
import { isMoneyRow, type LedgerEntry } from './row';
import type { Run, RunLog } from './run-log';

/**
 * What one run may spend. One invocation of a free Worker may make 50
 * subrequests; Cloudflare's two limit pages disagree on whether D1 queries
 * count, so the run budgets the sum: 20 + 24 stays under 50 with room for
 * the link lookup in `scheduled.ts`.
 */
export const BUDGET = {
  stripeCalls: 20,
  d1Queries: 24,
  pagesPerList: 3,
  inserts: 20,
} as const;

/** Stripe's largest page, and the page size every list asks for. */
export const PAGE_SIZE = 100;

/** Stripe keeps events 30 days (https://docs.stripe.com/api/events). */
export const EVENT_WINDOW_SECONDS = 30 * 24 * 60 * 60;

export interface ListedObject {
  readonly id: string;
  readonly created: number;
  readonly [key: string]: unknown;
}

export interface Page<T> {
  readonly items: readonly T[];
  readonly hasMore: boolean;
}

/** `after` is the id of the last item of the previous page (Stripe's `starting_after`). */
export interface StripeRecordReader {
  events(query: {
    types: readonly string[];
    createdGte: number;
    limit: number;
    after?: string | undefined;
  }): Promise<Page<StripeEventLike>>;
  sessions(query: {
    paymentLinkId: string;
    limit: number;
    after?: string | undefined;
  }): Promise<Page<ListedObject>>;
  refunds(query: {
    createdGte: number;
    limit: number;
    after?: string | undefined;
  }): Promise<Page<ListedObject>>;
  disputes(query: {
    createdGte: number;
    limit: number;
    after?: string | undefined;
  }): Promise<Page<ListedObject>>;
}

export interface Observation {
  readonly events: readonly StripeEventLike[];
  readonly sessions: readonly ListedObject[];
  readonly refunds: readonly ListedObject[];
  readonly disputes: readonly ListedObject[];
  readonly customerEvents: readonly StripeEventLike[];
  readonly incompleteLists: number;
  readonly stripeCalls: number;
}

type ListName =
  'events' | 'sessions' | 'refunds' | 'disputes' | 'customer-events';

type Log = (line: Record<string, unknown>) => void;

interface Meter {
  calls: number;
}

async function drain<T extends { readonly id: string }>(
  list: ListName,
  fetchPage: (after: string | undefined) => Promise<Page<T>>,
  meter: Meter,
  baseCalls: number,
  log: Log,
): Promise<{ items: T[]; complete: boolean }> {
  const items: T[] = [];
  let after: string | undefined;
  for (let page = 0; page < BUDGET.pagesPerList; page += 1) {
    if (baseCalls + meter.calls >= BUDGET.stripeCalls) {
      log({ event: 'reconcile', list, outcome: 'call-budget' });
      return { items, complete: false };
    }
    meter.calls += 1;
    let result: Page<T>;
    try {
      result = await fetchPage(after);
    } catch (error) {
      log({
        event: 'reconcile',
        list,
        outcome:
          error instanceof StripePermissionDenied ? 'permission' : 'error',
      });
      return { items, complete: false };
    }
    items.push(...result.items);
    const last = result.items.at(-1);
    if (!result.hasMore) return { items, complete: true };
    if (last === undefined) return { items, complete: false };
    after = last.id;
  }
  log({ event: 'reconcile', list, outcome: 'page-cap' });
  return { items, complete: false };
}

export interface ObserveInput {
  readonly reader: StripeRecordReader;
  readonly scope: WorkshopScope;
  readonly observedAt: number;
  readonly baseCalls: number;
  readonly log: Log;
}

export async function observe(input: ObserveInput): Promise<Observation> {
  const { reader, scope, observedAt, baseCalls, log } = input;
  const meter: Meter = { calls: 0 };
  let incomplete = 0;
  const note = (complete: boolean) => {
    if (!complete) incomplete += 1;
  };

  const sessions: ListedObject[] = [];
  for (const paymentLinkId of scope.linkIds) {
    const result = await drain(
      'sessions',
      (after) => reader.sessions({ paymentLinkId, limit: PAGE_SIZE, after }),
      meter,
      baseCalls,
      log,
    );
    sessions.push(...result.items);
    note(result.complete);
  }
  const sessionsIncomplete = incomplete > 0;

  const listEvents = (list: ListName, types: readonly string[]) =>
    drain(
      list,
      (after) =>
        reader.events({
          types,
          createdGte: observedAt - EVENT_WINDOW_SECONDS,
          limit: PAGE_SIZE,
          after,
        }),
      meter,
      baseCalls,
      log,
    );
  const events = await listEvents('events', MONEY_EVENTS);
  note(events.complete);

  let refunds: ListedObject[] = [];
  let disputes: ListedObject[] = [];
  const earliest = sessions.reduce<number | undefined>(
    (min, session) =>
      min === undefined || session.created < min ? session.created : min,
    undefined,
  );
  if (earliest !== undefined) {
    const createdGte = earliest;
    const refundList = await drain(
      'refunds',
      (after) => reader.refunds({ createdGte, limit: PAGE_SIZE, after }),
      meter,
      baseCalls,
      log,
    );
    refunds = refundList.items;
    note(refundList.complete);
    const disputeList = await drain(
      'disputes',
      (after) => reader.disputes({ createdGte, limit: PAGE_SIZE, after }),
      meter,
      baseCalls,
      log,
    );
    disputes = disputeList.items;
    note(disputeList.complete);
  } else if (sessionsIncomplete) {
    incomplete += 2;
  }
  // Last, so it takes no call from the money lists.
  const customerEvents = await listEvents('customer-events', CUSTOMER_EVENTS);
  note(customerEvents.complete);
  return {
    events: events.items,
    sessions,
    refunds,
    disputes,
    customerEvents: customerEvents.items,
    incompleteLists: incomplete,
    stripeCalls: meter.calls,
  };
}

export interface Candidate {
  readonly event: StripeEventLike;
  readonly row: LedgerEntry;
}

export interface Plan {
  readonly toInsert: readonly Candidate[];
  readonly deferred: number;
  readonly unreadable: number;
  readonly stripePlaceIds: ReadonlySet<string>;
}

const KIND_ORDER: Readonly<Record<LedgerEntry['kind'], number>> = {
  payment: 0,
  payment_failed: 1,
  refund: 2,
  dispute: 3,
  charge_refunded: 4,
  email_change: 5,
};

/** Oldest first. Edits newest first, so a capped run stores the one that counts. */
const age = (row: LedgerEntry): number =>
  row.kind === 'email_change' ? -row.eventCreated : row.eventCreated;

function synthetic(
  type: string,
  object: ListedObject,
  suffix: string,
  observedAt: number,
): StripeEventLike {
  return {
    id: `recon:${type}:${object.id}${suffix}`,
    type,
    created: observedAt,
    data: { object },
  };
}

export function planHeal(
  observed: Observation,
  entries: readonly LedgerEntry[],
  observedAt: number,
  limit: number = BUDGET.inserts,
): Plan {
  const ledgerRows = entries.filter(isMoneyRow);
  const eventIds = new Set(ledgerRows.map((row) => row.eventId));
  const typed = new Set(
    ledgerRows.map((row) => `${row.objectKey}\u0000${row.eventType}`),
  );
  const keys = new Set(ledgerRows.map((row) => row.objectKey));
  const editIds = new Set(
    entries.flatMap((e) => (e.kind === 'email_change' ? [e.eventId] : [])),
  );
  const candidates: Candidate[] = [];
  const stripePlaceIds = new Set<string>();
  let unreadable = 0;

  const admit = (event: StripeEventLike, wasSynthetic: boolean) => {
    let classified;
    try {
      classified = classify(event, observedAt * 1000);
    } catch {
      unreadable += 1;
      return;
    }
    if (classified.action === 'ignore') return;
    const { row } = classified;
    if (row.kind === 'email_change') {
      if (editIds.has(row.eventId)) return;
      editIds.add(row.eventId);
      candidates.push({ event, row });
      return;
    }
    if (eventIds.has(row.eventId)) return;
    if (wasSynthetic && keys.has(row.objectKey)) return;
    const typedKey = `${row.objectKey}\u0000${row.eventType}`;
    if (typed.has(typedKey)) return;
    eventIds.add(row.eventId);
    typed.add(typedKey);
    candidates.push({ event, row });
  };

  for (const event of observed.events) admit(event, false);
  for (const { row } of candidates) {
    if (isMoneyRow(row)) keys.add(row.objectKey);
  }
  for (const event of observed.customerEvents) admit(event, false);

  const seenSessions = new Set<string>();
  for (const session of observed.sessions) {
    if (seenSessions.has(session.id)) continue;
    seenSessions.add(session.id);
    const event = synthetic(
      'checkout.session.completed',
      session,
      '',
      observedAt,
    );
    let classified;
    try {
      classified = classify(event, observedAt * 1000);
    } catch {
      unreadable += 1;
      continue;
    }
    if (classified.action === 'ignore' || !isMoneyRow(classified.row)) continue;
    if (!isTestBooking(classified.row)) stripePlaceIds.add(session.id);
    admit(event, true);
  }
  for (const refund of observed.refunds) {
    admit(
      synthetic(
        'refund.updated',
        refund,
        `:${typeof refund.status === 'string' ? refund.status : ''}`,
        observedAt,
      ),
      true,
    );
  }
  for (const dispute of observed.disputes) {
    admit(
      synthetic(
        'charge.dispute.updated',
        dispute,
        `:${typeof dispute.status === 'string' ? dispute.status : ''}`,
        observedAt,
      ),
      true,
    );
  }

  const ordered = [...candidates].sort(
    (a, b) =>
      KIND_ORDER[a.row.kind] - KIND_ORDER[b.row.kind] ||
      age(a.row) - age(b.row) ||
      (a.row.eventId < b.row.eventId
        ? -1
        : a.row.eventId > b.row.eventId
          ? 1
          : 0),
  );
  const toInsert = ordered.slice(0, limit);
  const left = ordered.slice(limit);
  return {
    toInsert,
    deferred: left.filter((c) => !isPlaceOf(c, stripePlaceIds)).length,
    unreadable,
    stripePlaceIds,
  };
}

function isPlaceOf(candidate: Candidate, places: ReadonlySet<string>): boolean {
  return (
    candidate.row.kind === 'payment' && places.has(candidate.row.sessionId)
  );
}

export interface ReconcileDeps {
  readonly reader: StripeRecordReader;
  readonly ledger: Ledger;
  readonly runLog: RunLog;
  readonly scope: WorkshopScope;
  readonly observedAt: number;
  readonly baseCalls?: number;
  readonly log?: Log;
}

export async function runReconcile(deps: ReconcileDeps): Promise<Run> {
  const log = deps.log ?? (() => undefined);
  const baseCalls = deps.baseCalls ?? 0;
  const rows = await deps.ledger.all();
  const observed = await observe({
    reader: deps.reader,
    scope: deps.scope,
    observedAt: deps.observedAt,
    baseCalls,
    log,
  });
  const plan = planHeal(observed, rows, deps.observedAt);

  const stored: LedgerEntry[] = [];
  let inserted = 0;
  let failed = 0;
  for (const candidate of plan.toInsert) {
    try {
      const outcome = await recordEvent(
        deps.ledger,
        candidate.event,
        deps.observedAt * 1000,
      );
      if (outcome === 'inserted') inserted += 1;
      stored.push(candidate.row);
    } catch {
      log({ event: 'reconcile', outcome: 'append-failed' });
      if (!isPlaceOf(candidate, plan.stripePlaceIds)) failed += 1;
    }
  }

  const view = ledgerView([...rows, ...stored], deps.scope);
  const recorded = new Set(view.attendees.map((a) => a.sessionId));
  const recordPlaces = [...plan.stripePlaceIds].filter((id) =>
    recorded.has(id),
  ).length;
  const missingPlaces = plan.stripePlaceIds.size - recordPlaces;

  const run: Run = {
    ranAt: deps.observedAt,
    complete: observed.incompleteLists === 0,
    stripePlaces: plan.stripePlaceIds.size,
    recordPlaces,
    inserted,
    unhealed:
      missingPlaces +
      failed +
      plan.deferred +
      plan.unreadable +
      observed.incompleteLists,
    stripeCalls: baseCalls + observed.stripeCalls,
  };
  await deps.runLog.append(run);
  return run;
}
