import { classify, type StripeEventLike } from './classify';
import type { Ledger } from './ledger';

export type Ingested = 'inserted' | 'duplicate' | 'ignored';

/** The ledger refused or failed the write; the event itself was readable. */
export class LedgerFailure extends Error {
  constructor(override readonly cause: unknown) {
    super('the ledger did not store the event');
    this.name = 'LedgerFailure';
  }
}

/**
 * The one door into the payment record. The webhook and the reconciliation
 * both come through here, so a fact is read and guarded the same way whoever
 * brings it. A read failure throws what `classify` throws (`UnreadableEvent`
 * for a bad shape); a write failure throws `LedgerFailure`.
 */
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
