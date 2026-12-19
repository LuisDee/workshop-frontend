import { EVENT_RANK } from './events';
import type { PaymentFailedRow, PaymentRow, Row } from './row';

export type AttendeeState =
  | 'paid'
  | 'refunded'
  | 'part_refunded'
  | 'disputed'
  | 'failed'
  | 'refund_without_payment';

export interface Attendee {
  readonly sessionId: string | null;
  readonly name: string | null;
  readonly email: string | null;
  readonly instagram: string | null;
  readonly paidAmount: number;
  readonly refundedAmount: number;
  readonly currency: string;
  readonly link: string | null;
  readonly state: AttendeeState;
}

/** What makes a checkout one of this workshop's places. */
export interface WorkshopScope {
  /** Every payment link the workshop owns, read from Stripe by the caller. */
  readonly linkIds: readonly string[];
  /** The `workshop` label on every payment, the workshop's lookup key. */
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

export function compareRows(a: Row, b: Row): number {
  return (
    a.eventCreated - b.eventCreated ||
    EVENT_RANK[a.eventType] - EVENT_RANK[b.eventType] ||
    compareText(a.status, b.status) ||
    compareText(a.eventId, b.eventId)
  );
}

const compareText = (a: string, b: string): number =>
  a < b ? -1 : a > b ? 1 : 0;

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

function moneyBack(rows: readonly Row[]): Money {
  const refundObjects = latestPerObject(
    rows.filter((row) => row.kind === 'refund'),
  );
  const refunds = refundObjects.filter((row) => !REFUND_VOID.has(row.status));
  const chargeRows = rows.filter((row) => row.kind === 'charge_refunded');
  const chargeLevel = chargeRows.map((row) => row.amount);
  const newest = (list: readonly Row[]) =>
    Math.max(...list.map((row) => row.eventCreated), -Infinity);
  const chargeTotalIsNewer =
    chargeRows.length > 0 &&
    newest(chargeRows) > newest(rows.filter((row) => row.kind === 'refund'));
  const disputes = latestPerObject(
    rows.filter((row) => row.kind === 'dispute'),
  );
  return {
    refunded: Math.max(
      sum(refunds.map((row) => row.amount)),
      chargeTotalIsNewer ? Math.max(...chargeLevel, 0) : 0,
    ),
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
    if (intent !== undefined) return intent;
    return row.chargeId === null
      ? `object:${row.objectId}`
      : `charge:${row.chargeId}`;
  };
}

function stateOf(paid: number, money: Money): AttendeeState {
  if (money.disputed) return 'disputed';
  if (money.refunded <= 0) return 'paid';
  return money.refunded >= paid ? 'refunded' : 'part_refunded';
}

export function attendees(
  rows: readonly Row[],
  scope: WorkshopScope,
): Attendee[] {
  const groupOf = groupResolver(rows);
  const sorted = [...rows].sort(compareRows);

  const payments = new Map<string, PaymentRow>();
  const failures = new Map<string, PaymentFailedRow>();
  const elsewhere = new Set<string>();
  for (const row of sorted) {
    if (row.kind !== 'payment' && row.kind !== 'payment_failed') continue;
    if (!inScope(row, scope)) {
      if (row.paymentIntent !== null) elsewhere.add(row.paymentIntent);
      continue;
    }
    if (row.kind === 'payment' && !payments.has(row.sessionId)) {
      payments.set(row.sessionId, row);
    }
    if (row.kind === 'payment_failed' && !failures.has(row.sessionId)) {
      failures.set(row.sessionId, row);
    }
  }

  const moneyRows = new Map<string, [Row, ...Row[]]>();
  for (const row of sorted) {
    if (row.kind === 'payment' || row.kind === 'payment_failed') continue;
    const key = groupOf(row);
    const earlier = moneyRows.get(key);
    moneyRows.set(key, earlier === undefined ? [row] : [...earlier, row]);
  }

  const out: { order: string; attendee: Attendee }[] = [];
  const claimed = new Set<string>(elsewhere);
  for (const payment of payments.values()) {
    const intent = payment.paymentIntent;
    const mine = intent === null ? [] : (moneyRows.get(intent) ?? []);
    if (intent !== null) claimed.add(intent);
    const money = moneyBack(mine);
    out.push({
      order: `1|${payment.sessionId}`,
      attendee: {
        sessionId: payment.sessionId,
        name: payment.buyerName,
        email: payment.buyerEmail,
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
      order: `1|${row.sessionId}`,
      attendee: {
        sessionId: row.sessionId,
        name: row.buyerName,
        email: row.buyerEmail,
        instagram: row.instagram,
        paidAmount: 0,
        refundedAmount: 0,
        currency: row.currency,
        link: row.paymentLinkId,
        state: 'failed',
      },
    });
  }
  for (const [key, group] of moneyRows) {
    if (claimed.has(key)) continue;
    const money = moneyBack(group);
    out.push({
      order: `2|${key}`,
      attendee: {
        sessionId: null,
        name: null,
        email: null,
        instagram: null,
        paidAmount: 0,
        refundedAmount: money.refunded,
        currency: group[0].currency,
        link: null,
        state: 'refund_without_payment',
      },
    });
  }
  return out
    .sort((a, b) => (a.order < b.order ? -1 : a.order > b.order ? 1 : 0))
    .map((entry) => entry.attendee);
}
