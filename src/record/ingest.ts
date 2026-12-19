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
