import { compareRows, latestEmailChanges } from '../record/derive';
import type { Ledger } from '../record/ledger';
import type { EmailChangeRow, LedgerEntry, PaymentRow } from '../record/row';
import type {
  CorrectionIntent,
  EmailLogEvent,
  EmailStore,
  Intent,
} from './ports';
import { eventsOf, foldIntent, groupEvents } from './state';

const addressOf = (email: string | null): string => (email ?? '').toLowerCase();

const differs = (change: EmailChangeRow, payment: PaymentRow): boolean =>
  addressOf(change.email) !== addressOf(payment.buyerEmail);

/** Whether the buyer's address now differs from the one typed at checkout. */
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

/** Whether a newer edit has replaced the address this correction is for. */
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
 * that one stood down because of the correction and so never reached it.
 */
export function correctionIntents(
  entries: readonly LedgerEntry[],
  events: readonly EmailLogEvent[],
): CorrectionIntent[] {
  const changes = latestEmailChanges(entries);
  const grouped = groupEvents(events);
  const stoodDown = (sessionId: string): boolean => {
    const first = foldIntent(
      eventsOf(grouped, { sessionId, kind: 'confirmation' }),
      0,
    );
    return first.state === 'skipped' && first.reason === 'email-corrected';
  };
  const payments = entries
    .filter((entry): entry is PaymentRow => entry.kind === 'payment')
    .sort(compareRows);
  const intents = new Map<string, CorrectionIntent>();
  for (const payment of payments) {
    const { sessionId, customerId } = payment;
    const change = customerId === null ? undefined : changes.get(customerId);
    if (change === undefined || intents.has(sessionId)) continue;
    if (!differs(change, payment) && !stoodDown(sessionId)) continue;
    intents.set(sessionId, {
      kind: 'corrected-confirmation',
      sessionId,
      address: addressOf(change.email),
      createdAt: change.eventCreated,
    });
  }
  return [...intents.values()];
}

/** Every email there is to account for: the stored intents and the corrections. */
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
