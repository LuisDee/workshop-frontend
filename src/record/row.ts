import type { HandledEvent } from './events';

interface Common {
  readonly eventId: string;
  readonly objectId: string;
  readonly objectKey: string;
  readonly eventType: HandledEvent;
  readonly paymentIntent: string | null;
  readonly chargeId: string | null;
  readonly customerId: string | null;
  readonly amount: number;
  readonly currency: string;
  readonly status: string;
  readonly eventCreated: number;
  readonly storedAt: number;
}

interface Buyer {
  readonly sessionId: string;
  readonly paymentLinkId: string | null;
  readonly mode: string | null;
  readonly workshop: string | null;
  readonly buyerName: string | null;
  readonly buyerEmail: string | null;
  readonly instagram: string | null;
}

export interface PaymentRow extends Common, Buyer {
  readonly kind: 'payment';
}

export interface PaymentFailedRow extends Common, Buyer {
  readonly kind: 'payment_failed';
}

export interface RefundRow extends Common {
  readonly kind: 'refund';
}

export interface ChargeRefundedRow extends Common {
  readonly kind: 'charge_refunded';
}

export interface DisputeRow extends Common {
  readonly kind: 'dispute';
}

export type Row =
  PaymentRow | PaymentFailedRow | RefundRow | ChargeRefundedRow | DisputeRow;

export type RowKind = Row['kind'];

/** A Stripe customer's email was edited. It holds no money and no place. */
export interface EmailChangeRow {
  readonly kind: 'email_change';
  readonly eventId: string;
  readonly customerId: string;
  readonly email: string | null;
  readonly previousEmail: string | null;
  readonly eventCreated: number;
  readonly storedAt: number;
}

export type LedgerEntry = Row | EmailChangeRow;

export const isMoneyRow = (entry: LedgerEntry): entry is Row =>
  entry.kind !== 'email_change';

export const ROW_KINDS = [
  'payment',
  'payment_failed',
  'refund',
  'charge_refunded',
  'dispute',
] as const satisfies readonly RowKind[];
