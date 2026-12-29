import { classify, type StripeEventLike } from './classify';
import type { Ledger } from './ledger';

export type Ingested = 'inserted' | 'duplicate' | 'ignored';

export class LedgerFailure extends Error {
  constructor(override readonly cause: unknown) {
    super('the ledger did not store the event');
    this.name = 'LedgerFailure';
  }
}

export async function recordEvent(
  ledger: Ledger,
  event: StripeEventLike,
  storedAt: number,
): Promise<Ingested> {
  const classified = classify(event, storedAt);
  if (classified.action === 'ignore') return 'ignored';
  try {
    return await ledger.append(classified.row);
  } catch (error) {
    throw new LedgerFailure(error);
  }
}

/** Whether the event records an edit of a customer's email. */
export function changesEmail(event: StripeEventLike): boolean {
  const classified = classify(event, 0);
  return (
    classified.action === 'record' && classified.row.kind === 'email_change'
  );
}

/**
 * The checkout session a stored event paid for, or undefined when the event
 * is not a payment (a refund, a dispute, an unpaid session, an unhandled type).
 */
export function paidSessionId(event: StripeEventLike): string | undefined {
  const classified = classify(event, 0);
  return classified.action === 'record' && classified.row.kind === 'payment'
    ? classified.row.sessionId
    : undefined;
}
