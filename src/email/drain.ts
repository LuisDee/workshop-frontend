import type { Site, Workshop } from '../lib/content-schema';
import {
  bookingNumber,
  compareRows,
  ledgerView,
  placesTaken,
  type LedgerView,
} from '../record/derive';
import type { Ledger } from '../record/ledger';
import type { LedgerEntry, PaymentRow } from '../record/row';
import { emailCorrected, readOwed, superseded } from './corrections';
import {
  POLICY,
  type DrainReport,
  type EmailEvent,
  type EmailKind,
  type EmailLogEvent,
  type EmailSender,
  type EmailStore,
  type Intent,
  type SendResult,
  type SkipReason,
  type Subject,
} from './ports';
import type { EmailAddress } from './config';
import { KINDS, type KindContext } from './kinds';
import { eventsOf, foldFor, groupEvents, mayHaveSent } from './state';

export interface DrainDeps {
  readonly store: EmailStore;
  readonly ledger: Ledger;
  readonly sender: EmailSender;
  readonly organisers: readonly EmailAddress[];
  readonly workshop: Workshop;
  readonly site: Site;
  readonly now: () => number;
  readonly log: (line: Record<string, unknown>) => void;
}

export const DRAIN_BATCH = 25;

const SAFE_REASON = /^[a-z0-9][a-z0-9._:-]{0,59}$/i;
const safeReason = (reason: string): string =>
  SAFE_REASON.test(reason) ? reason : 'provider-error';

interface Run {
  readonly deps: DrainDeps;
  readonly report: { -readonly [K in keyof DrainReport]: number };
  rows: Promise<Awaited<ReturnType<Ledger['all']>>> | undefined;
}

const loadRows = (run: Run) => (run.rows ??= run.deps.ledger.all());

function earliestPayment(
  rows: readonly LedgerEntry[],
  sessionId: string,
): PaymentRow | undefined {
  return rows
    .filter(
      (row): row is PaymentRow =>
        row.kind === 'payment' && row.sessionId === sessionId,
    )
    .sort(compareRows)[0];
}

function skipReason(
  run: Run,
  intent: Intent,
  row: PaymentRow,
  rows: readonly LedgerEntry[],
  view: LedgerView,
  first: boolean,
): SkipReason | null {
  const { workshop } = run.deps;
  if (
    intent.kind === 'corrected-confirmation' &&
    superseded(rows, row, intent.address)
  ) {
    return 'superseded';
  }
  if (row.mode !== 'payment' || row.workshop !== workshop.stripeLookupKey) {
    return 'other-product';
  }
  // A correction has its own clock: the edit's time, not the payment's.
  const since =
    intent.kind === 'corrected-confirmation'
      ? intent.editedAt
      : row.eventCreated;
  if (first && run.deps.now() - since > POLICY.maxAgeSeconds) {
    return 'too-old';
  }
  const state = view.attendees.find(
    (attendee) => attendee.sessionId === row.sessionId,
  )?.state;
  if (state === 'refunded') return 'refunded';
  if (state === 'disputed') return 'disputed';
  // Before a retry too: the checkout address is known to be wrong, and it may
  // be a stranger's.
  if (intent.kind === 'confirmation' && emailCorrected(rows, row)) {
    return 'email-corrected';
  }
  return null;
}

/**
 * A correction back to the checkout address repeats the first confirmation
 * under its key. After a try that may have arrived, it may go only while the
 * provider still holds that key and would drop the repeat.
 */
function keyMayBeGone(run: Run, firstLog: readonly EmailLogEvent[]): boolean {
  const [tried] = mayHaveSent(firstLog);
  return (
    tried !== undefined && run.deps.now() - tried.at > POLICY.providerKeySeconds
  );
}

async function sendWithTimeout(
  run: Run,
  message: Parameters<EmailSender['send']>[0],
): Promise<SendResult> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<SendResult>((resolve) => {
    timer = setTimeout(() => {
      resolve({ ok: false, retryable: true, reason: 'timeout' });
    }, POLICY.sendTimeoutMs);
  });
  try {
    return await Promise.race([run.deps.sender.send(message), timeout]);
  } catch {
    return { ok: false, retryable: true, reason: 'sender-threw' };
  } finally {
    clearTimeout(timer);
  }
}

async function attemptIntent(
  run: Run,
  intent: Intent,
  grouped: ReadonlyMap<string, readonly EmailLogEvent[]>,
): Promise<void> {
  const { deps, report } = run;
  const { sessionId } = intent;
  const events = eventsOf(grouped, intent);
  const subject: Subject =
    intent.kind === 'corrected-confirmation'
      ? { kind: intent.kind, address: intent.address }
      : { kind: intent.kind };
  const log = (outcome: string, reason?: string) => {
    deps.log({
      event: 'email-drain',
      sessionId,
      kind: intent.kind,
      outcome,
      ...(reason === undefined ? {} : { reason }),
    });
  };
  const write = (
    seq: number,
    event: EmailEvent,
    extra: { providerId?: string; reason?: string } = {},
  ) =>
    deps.store.append({
      sessionId,
      ...subject,
      seq,
      event,
      at: deps.now(),
      providerId: extra.providerId ?? null,
      reason: extra.reason ?? null,
    });
  const finish = async (
    seq: number,
    event: 'failed' | 'retry' | 'skipped' | 'sent',
    counter: 'failed' | 'retried' | 'skipped' | 'sent',
    extra: { providerId?: string; reason?: string } = {},
  ) => {
    if ((await write(seq, event, extra)) === 'taken') {
      report.lost += 1;
      log('lost');
      return;
    }
    report[counter] += 1;
    log(event, extra.reason);
  };

  const state = foldFor(intent, events, deps.now());
  if (state.state === 'failed' && !state.recorded) {
    await finish(state.nextSeq, 'failed', 'failed', { reason: state.reason });
    return;
  }
  if (state.state !== 'due') return;

  if ((await write(state.nextSeq, 'claimed')) === 'taken') {
    report.lost += 1;
    log('claim-taken');
    return;
  }
  const outcomeSeq = state.nextSeq + 1;

  // A correction is checked against the record as it is after the claim, not
  // as it was for the batch: the address may have changed since.
  const rows =
    intent.kind === 'corrected-confirmation'
      ? await deps.ledger.all()
      : await loadRows(run);
  const payment = earliestPayment(rows, sessionId);
  if (payment === undefined) {
    await finish(outcomeSeq, 'failed', 'failed', { reason: 'no-payment-row' });
    return;
  }
  const scope = {
    linkIds: [],
    workshop: deps.workshop.stripeLookupKey,
  };
  const view = ledgerView(rows, scope);
  // A correction back to the checkout address is the first confirmation itself,
  // so it goes out under that one's key: a send taken but never confirmed is
  // then dropped by the provider instead of arriving twice.
  const toCheckout =
    intent.kind === 'corrected-confirmation' &&
    intent.address === (payment.buyerEmail ?? '').toLowerCase();
  const firstLog = eventsOf(grouped, { sessionId, kind: 'confirmation' });
  const skip =
    skipReason(run, intent, payment, rows, view, state.attempt === 1) ??
    (toCheckout && keyMayBeGone(run, firstLog) ? 'key-expired' : null);
  if (skip !== null) {
    await finish(outcomeSeq, 'skipped', 'skipped', { reason: skip });
    return;
  }
  const spec = KINDS[toCheckout ? 'confirmation' : intent.kind];
  const context: KindContext = {
    workshop: deps.workshop,
    site: deps.site,
    payment:
      intent.kind === 'corrected-confirmation' && !toCheckout
        ? { ...payment, buyerEmail: intent.address }
        : payment,
    organisers: deps.organisers,
    bookingNumber: bookingNumber(rows, scope, sessionId),
    placesTaken: placesTaken(view),
  };
  const to = spec.recipients(context);
  if (typeof to === 'string') {
    await finish(outcomeSeq, 'skipped', 'skipped', { reason: to });
    return;
  }
  const rendered = spec.render(context);
  if (rendered === undefined) {
    await finish(outcomeSeq, 'failed', 'failed', {
      reason: 'no-booking-number',
    });
    return;
  }
  const result = await sendWithTimeout(run, {
    to,
    subject: rendered.subject,
    html: rendered.html,
    text: rendered.text,
    idempotencyKey: await spec.idempotencyKey(sessionId, to),
  });
  if (result.ok) {
    await finish(outcomeSeq, 'sent', 'sent', { providerId: result.providerId });
    return;
  }
  const reason = safeReason(result.reason);
  const final = !result.retryable || state.attempt >= POLICY.maxAttempts;
  await finish(
    outcomeSeq,
    final ? 'failed' : 'retry',
    final ? 'failed' : 'retried',
    { reason },
  );
}

async function drainIntents(
  deps: DrainDeps,
  pick: (intents: Intent[]) => Intent[],
): Promise<DrainReport> {
  const run: Run = {
    deps,
    report: { sent: 0, retried: 0, failed: 0, skipped: 0, lost: 0 },
    rows: undefined,
  };
  try {
    const { intents, events } = await readOwed(deps.store, deps.ledger);
    const grouped = groupEvents(events);
    const now = deps.now();
    const perKind = new Map<EmailKind, number>();
    const chosen = pick(intents)
      .filter((intent) => {
        const folded = foldFor(intent, eventsOf(grouped, intent), now);
        return (
          folded.state === 'due' ||
          (folded.state === 'failed' && !folded.recorded)
        );
      })
      .filter((intent) => {
        const taken = perKind.get(intent.kind) ?? 0;
        perKind.set(intent.kind, taken + 1);
        return taken < DRAIN_BATCH;
      });
    for (const intent of chosen) {
      try {
        await attemptIntent(run, intent, grouped);
      } catch (error) {
        deps.log({
          event: 'email-drain',
          sessionId: intent.sessionId,
          kind: intent.kind,
          outcome: 'error',
          reason: error instanceof Error ? error.name : 'unknown',
        });
      }
    }
  } catch (error) {
    deps.log({
      event: 'email-drain',
      outcome: 'error',
      reason: error instanceof Error ? error.name : 'unknown',
    });
  }
  return run.report;
}

export function drainDue(deps: DrainDeps): Promise<DrainReport> {
  return drainIntents(deps, (intents) => intents);
}

export function drainSession(
  deps: DrainDeps,
  sessionId: string,
): Promise<DrainReport> {
  return drainIntents(deps, (intents) =>
    intents.filter((intent) => intent.sessionId === sessionId),
  );
}
