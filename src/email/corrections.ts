import { compareRows, latestEmailChanges } from '../record/derive';
import type { Ledger } from '../record/ledger';
import type { EmailChangeRow, LedgerEntry, PaymentRow } from '../record/row';
import {
  type CorrectionIntent,
  type EmailLogEvent,
  type EmailStore,
  type Intent,
} from './ports';
import { eventsOf, foldIntent, groupEvents } from './state';

const addressOf = (email: string | null): string => (email ?? '').toLowerCase();

const differs = (change: EmailChangeRow, payment: PaymentRow): boolean =>
  addressOf(change.email) !== addressOf(payment.buyerEmail);

export function emailCorrected(
  entries: readonly LedgerEntry[],
  payment: PaymentRow,
): boolean {
  const change =
    payment.customerId === null
      ? undefined
      : latestEmailChanges(entries).get(payment.customerId);
  return change !== undefined && differs(change, payment);
}

export function superseded(
  entries: readonly LedgerEntry[],
  payment: PaymentRow,
  address: string,
): boolean {
  const change =
    payment.customerId === null
      ? undefined
      : latestEmailChanges(entries).get(payment.customerId);
  return change === undefined || addressOf(change.email) !== address;
}

/**
 * The confirmations owed to a corrected address, worked out from the record at
 * drain time. The checkout address belongs to the first confirmation, unless
 * that one ended without being sent and so never reached it.
 */
export function correctionIntents(
  entries: readonly LedgerEntry[],
  events: readonly EmailLogEvent[],
): CorrectionIntent[] {
  const changes = latestEmailChanges(entries);
  const grouped = groupEvents(events);
  // The first confirmation ended without being sent, for whatever reason.
  // Whether the checkout address may have one now is the drain's decision.
  const endedUnsent = (sessionId: string): boolean => {
    const log = eventsOf(grouped, { sessionId, kind: 'confirmation' });
    const { state } = foldIntent(log, 0);
    return state === 'skipped' || state === 'failed';
  };
  const payments = entries
    .filter((entry): entry is PaymentRow => entry.kind === 'payment')
    .sort(compareRows);
  const intents = new Map<string, CorrectionIntent>();
  for (const payment of payments) {
    const { sessionId, customerId } = payment;
    const change = customerId === null ? undefined : changes.get(customerId);
    if (change === undefined || intents.has(sessionId)) continue;
    if (!differs(change, payment) && !endedUnsent(sessionId)) continue;
    intents.set(sessionId, {
      kind: 'corrected-confirmation',
      sessionId,
      address: addressOf(change.email),
      editedAt: change.eventCreated,
    });
  }
  return [...intents.values()];
}

export async function readOwed(
  store: EmailStore,
  ledger: Ledger,
): Promise<{ intents: Intent[]; events: EmailLogEvent[] }> {
  const [stored, events, entries] = await Promise.all([
    store.intents(),
    store.events(),
    ledger.all(),
  ]);
  return {
    intents: [...stored, ...correctionIntents(entries, events)],
    events,
  };
}
