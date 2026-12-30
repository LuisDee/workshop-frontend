import { EVENT_RANK } from './events';
import {
  isMoneyRow,
  type EmailChangeRow,
  type LedgerEntry,
  type PaymentFailedRow,
  type PaymentRow,
  type Row,
} from './row';

export type AttendeeState =
  'paid' | 'refunded' | 'part_refunded' | 'disputed' | 'failed';

export interface Attendee {
  readonly sessionId: string;
  readonly name: string | null;
  readonly email: string | null;
  readonly instagram: string | null;
  readonly paidAmount: number;
  readonly refundedAmount: number;
  readonly currency: string;
  readonly link: string | null;
  readonly state: AttendeeState;
}

export const NO_PAYMENT_REQUIRED = 'no_payment_required';

/**
 * A checkout that cost nothing. Stripe reports a 100% off order in payment mode
 * as `paid` with an amount_total of 0, so the amount decides; a row marked
 * `no_payment_required` counts too.
 */
export function isTestBooking(row: Row): boolean {
  return (
    row.kind === 'payment' &&
    (row.status === NO_PAYMENT_REQUIRED || row.amount === 0)
  );
}

export interface TestBooking {
  readonly sessionId: string;
  readonly name: string | null;
  readonly email: string | null;
  readonly instagram: string | null;
  readonly currency: string;
  readonly link: string | null;
}

export interface WorkshopScope {
  /** Every payment link the workshop owns, read from Stripe by the caller. */
  readonly linkIds: readonly string[];
  readonly workshop: string;
}

/**
 * A place is a payment-mode checkout that came from one of the workshop's own
 * links or carries its label. Every other row stays in the record and is not
 * counted: a lesson bought on the same account, a dashboard invoice, a card
 * saved in setup mode.
 */
export function inScope(
  row: PaymentRow | PaymentFailedRow,
  scope: WorkshopScope,
): boolean {
  if (row.mode !== 'payment') return false;
  const ownLink =
    row.paymentLinkId !== null && scope.linkIds.includes(row.paymentLinkId);
  return ownLink || row.workshop === scope.workshop;
}

const compareText = (a: string, b: string): number =>
  a < b ? -1 : a > b ? 1 : 0;

const STATUS_RANK: Readonly<Record<string, number>> = {
  pending: 0,
  requires_action: 1,
  succeeded: 2,
  failed: 3,
  canceled: 3,
};
const UNRANKED = 100;
const statusRank = (status: string): number => STATUS_RANK[status] ?? UNRANKED;

export function compareRows(a: Row, b: Row): number {
  return (
    a.eventCreated - b.eventCreated ||
    EVENT_RANK[a.eventType] - EVENT_RANK[b.eventType] ||
    statusRank(a.status) - statusRank(b.status) ||
    compareText(a.status, b.status) ||
    a.amount - b.amount ||
    compareText(a.eventId, b.eventId)
  );
}

const DISPUTE_RESOLVED = new Set(['won', 'warning_closed', 'prevented']);
const REFUND_VOID = new Set(['failed', 'canceled']);

function latestPerObject<T extends Row>(rows: readonly T[]): T[] {
  const latest = new Map<string, T>();
  for (const row of rows) latest.set(row.objectId, row);
  return [...latest.values()];
}

function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

interface Money {
  readonly refunded: number;
  readonly disputed: boolean;
}

/**
 * `rows` are in `compareRows` order. Refunded is the sum over refund objects
 * whose latest status is not failed or canceled. `charge.refunded` carries
 * Stripe's running `amount_refunded`, a snapshot and not a delta, so it speaks
 * only when no refund object has arrived, and then only its newest value.
 */
function moneyBack(rows: readonly Row[]): Money {
  const refunds = latestPerObject(rows.filter((row) => row.kind === 'refund'));
  const snapshot = rows.findLast((row) => row.kind === 'charge_refunded');
  const disputes = latestPerObject(
    rows.filter((row) => row.kind === 'dispute'),
  );
  return {
    refunded:
      refunds.length > 0
        ? sum(
            refunds
              .filter((row) => !REFUND_VOID.has(row.status))
              .map((row) => row.amount),
          )
        : (snapshot?.amount ?? 0),
    disputed: disputes.some((row) => !DISPUTE_RESOLVED.has(row.status)),
  };
}

function groupResolver(rows: readonly Row[]): (row: Row) => string {
  const byCharge = new Map<string, string>();
  for (const row of [...rows].sort(compareRows)) {
    if (row.chargeId !== null && row.paymentIntent !== null) {
      if (!byCharge.has(row.chargeId)) {
        byCharge.set(row.chargeId, row.paymentIntent);
      }
    }
  }
  return (row) => {
    const intent =
      row.paymentIntent ??
      (row.chargeId === null ? undefined : byCharge.get(row.chargeId));
    return intent ?? `object:${row.objectId}`;
  };
}

function stateOf(paid: number, money: Money): AttendeeState {
  if (money.disputed) return 'disputed';
  if (money.refunded <= 0) return 'paid';
  return money.refunded >= paid ? 'refunded' : 'part_refunded';
}

const addressKey = (email: string | null): string =>
  (email ?? '').toLowerCase();

/**
 * The edit that stands for each customer. Stripe stamps whole seconds and
 * delivers in any order, so within the newest second the winner is the address
 * that no other edit replaced, and the greatest event id when that does not
 * single one out.
 */
export function latestEmailChanges(
  entries: readonly LedgerEntry[],
): Map<string, EmailChangeRow> {
  const newest = new Map<string, EmailChangeRow[]>();
  for (const entry of entries) {
    if (entry.kind !== 'email_change') continue;
    const held = newest.get(entry.customerId);
    const second = held?.[0]?.eventCreated;
    if (second === undefined || entry.eventCreated > second) {
      newest.set(entry.customerId, [entry]);
    } else if (entry.eventCreated === second) {
      held?.push(entry);
    }
  }
  const latest = new Map<string, EmailChangeRow>();
  for (const [customerId, rows] of newest) {
    const standing = rows.filter(
      (row) =>
        !rows.some(
          (other) =>
            other !== row &&
            addressKey(other.previousEmail) === addressKey(row.email),
        ),
    );
    const winner = (standing.length > 0 ? standing : rows).reduce((a, b) =>
      compareText(a.eventId, b.eventId) >= 0 ? a : b,
    );
    latest.set(customerId, winner);
  }
  return latest;
}

export type UnmatchedKind = 'refund' | 'charge_refunded' | 'dispute';

export interface Unmatched {
  readonly kind: UnmatchedKind;
  readonly objectId: string;
  readonly paymentIntent: string | null;
  readonly chargeId: string | null;
  readonly amount: number;
  readonly status: string;
}

export interface LedgerView {
  readonly attendees: Attendee[];
  readonly testBookings: TestBooking[];
  readonly unmatched: Unmatched[];
}

export function ledgerView(
  entries: readonly LedgerEntry[],
  scope: WorkshopScope,
): LedgerView {
  const rows = entries.filter(isMoneyRow);
  const changes = latestEmailChanges(entries);
  const emailOf = (row: PaymentRow | PaymentFailedRow): string | null => {
    const change =
      row.customerId === null ? undefined : changes.get(row.customerId);
    return change === undefined ? row.buyerEmail : change.email;
  };
  const groupOf = groupResolver(rows);
  const sorted = [...rows].sort(compareRows);

  const payments = new Map<string, PaymentRow>();
  const failures = new Map<string, PaymentFailedRow>();
  for (const row of sorted) {
    if (row.kind !== 'payment' && row.kind !== 'payment_failed') continue;
    if (!inScope(row, scope)) continue;
    if (row.kind === 'payment' && !payments.has(row.sessionId)) {
      payments.set(row.sessionId, row);
    }
    if (row.kind === 'payment_failed' && !failures.has(row.sessionId)) {
      failures.set(row.sessionId, row);
    }
  }

  const moneyRows = new Map<string, Row[]>();
  for (const row of sorted) {
    const key = groupOf(row);
    moneyRows.set(key, [...(moneyRows.get(key) ?? []), row]);
  }

  const out: { order: string; attendee: Attendee }[] = [];
  const testBookings: TestBooking[] = [];
  const claimed = new Set<string>();
  for (const payment of payments.values()) {
    if (isTestBooking(payment)) {
      testBookings.push({
        sessionId: payment.sessionId,
        name: payment.buyerName,
        email: emailOf(payment),
        instagram: payment.instagram,
        currency: payment.currency,
        link: payment.paymentLinkId,
      });
      continue;
    }
    const intent = payment.paymentIntent;
    const mine = intent === null ? [] : (moneyRows.get(intent) ?? []);
    if (intent !== null) claimed.add(intent);
    const money = moneyBack(mine);
    out.push({
      order: payment.sessionId,
      attendee: {
        sessionId: payment.sessionId,
        name: payment.buyerName,
        email: emailOf(payment),
        instagram: payment.instagram,
        paidAmount: payment.amount,
        refundedAmount: Math.min(money.refunded, payment.amount),
        currency: payment.currency,
        link: payment.paymentLinkId,
        state: stateOf(payment.amount, money),
      },
    });
  }
  for (const row of failures.values()) {
    if (payments.has(row.sessionId)) continue;
    out.push({
      order: row.sessionId,
      attendee: {
        sessionId: row.sessionId,
        name: row.buyerName,
        email: emailOf(row),
        instagram: row.instagram,
        paidAmount: 0,
        refundedAmount: 0,
        currency: row.currency,
        link: row.paymentLinkId,
        state: 'failed',
      },
    });
  }

  const unmatched: Unmatched[] = [];
  for (const [key, group] of moneyRows) {
    if (claimed.has(key)) continue;
    for (const row of latestPerObject(group)) {
      if (row.kind === 'payment' || row.kind === 'payment_failed') continue;
      unmatched.push({
        kind: row.kind,
        objectId: row.objectId,
        paymentIntent: row.paymentIntent,
        chargeId: row.chargeId,
        amount: row.amount,
        status: row.status,
      });
    }
  }
  return {
    attendees: out
      .sort((a, b) => compareText(a.order, b.order))
      .map((entry) => entry.attendee),
    testBookings: testBookings.sort((a, b) =>
      compareText(a.sessionId, b.sessionId),
    ),
    unmatched: unmatched.sort(
      (a, b) =>
        compareText(a.kind, b.kind) || compareText(a.objectId, b.objectId),
    ),
  };
}

export function placesTaken(view: LedgerView): number {
  return view.attendees.filter(
    (attendee) => attendee.state !== 'failed' && attendee.state !== 'refunded',
  ).length;
}

export function bookingNumber(
  entries: readonly LedgerEntry[],
  scope: WorkshopScope,
  sessionId: string,
): number | undefined {
  const first = new Map<string, PaymentRow>();
  const stored = (a: Row, b: Row) =>
    a.storedAt - b.storedAt || compareRows(a, b);
  for (const row of entries.filter(isMoneyRow).sort(stored)) {
    if (row.kind !== 'payment' || !inScope(row, scope)) continue;
    if (!first.has(row.sessionId)) first.set(row.sessionId, row);
  }
  for (const [id, row] of first) if (isTestBooking(row)) first.delete(id);
  const position = [...first.keys()].indexOf(sessionId);
  return position === -1 ? undefined : position + 1;
}
