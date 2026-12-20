import type { Site, Workshop } from '../lib/content-schema';
import { compareRows, ledgerView } from '../record/derive';
import type { Ledger } from '../record/ledger';
import type { PaymentRow } from '../record/row';
import {
  EMAIL_KIND,
  POLICY,
  type DrainReport,
  type EmailEvent,
  type EmailLogEvent,
  type EmailSender,
  type EmailStore,
  type Intent,
  type SendResult,
  type SkipReason,
} from './ports';
import { renderConfirmation } from './render';
import { eventsOf, foldIntent, groupEvents } from './state';

export interface DrainDeps {
  readonly store: EmailStore;
  readonly ledger: Ledger;
  readonly sender: EmailSender;
  readonly workshop: Workshop;
  readonly site: Site;
  /** Seconds since the epoch. */
  readonly now: () => number;
  readonly log: (line: Record<string, unknown>) => void;
}

/** One run starts at most this many intents, so it stays inside a Worker's request budget. The next run takes the rest. */
export const DRAIN_BATCH = 25;

const MAX_ADDRESS = 254;
const MAX_LOCAL_PART = 64;

/** One address, no whitespace or control characters, no list or header punctuation. */
export function isSendableAddress(address: string): boolean {
  if (address.length > MAX_ADDRESS) return false;
  if (/[\s\p{Cc},;<>()[\]\\"']/u.test(address)) return false;
  const parts = address.split('@');
  if (parts.length !== 2) return false;
  const [local = '', domain = ''] = parts;
  if (local === '' || local.length > MAX_LOCAL_PART) return false;
  return (
    domain.includes('.') &&
    !domain.startsWith('.') &&
    !domain.endsWith('.') &&
    !domain.includes('..')
  );
}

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
  rows: readonly Awaited<ReturnType<Ledger['all']>>[number][],
  sessionId: string,
): PaymentRow | undefined {
  return rows
    .filter(
      (row): row is PaymentRow =>
        row.kind === 'payment' && row.sessionId === sessionId,
    )
    .sort(compareRows)[0];
}

async function skipReason(
  run: Run,
  row: PaymentRow,
  firstAttempt: boolean,
): Promise<SkipReason | null> {
  const { workshop } = run.deps;
  if (row.mode !== 'payment' || row.workshop !== workshop.stripeLookupKey) {
    return 'other-product';
  }
  if (
    firstAttempt &&
    run.deps.now() - row.eventCreated > POLICY.maxAgeSeconds
  ) {
    return 'too-old';
  }
  const view = ledgerView(await loadRows(run), {
    linkIds: [],
    workshop: workshop.stripeLookupKey,
  });
  const state = view.attendees.find(
    (attendee) => attendee.sessionId === row.sessionId,
  )?.state;
  if (state === 'refunded') return 'refunded';
  if (state === 'disputed') return 'disputed';
  if (row.buyerEmail === null || row.buyerEmail === '') return 'no-address';
  if (!isSendableAddress(row.buyerEmail)) return 'invalid-address';
  return null;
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
  events: readonly EmailLogEvent[],
): Promise<void> {
  const { deps, report } = run;
  const { sessionId } = intent;
  const log = (outcome: string, reason?: string) => {
    deps.log({
      event: 'email-drain',
      sessionId,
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
      kind: EMAIL_KIND,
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

  const state = foldIntent(events, deps.now());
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

  const payment = earliestPayment(await loadRows(run), sessionId);
  if (payment === undefined) {
    await finish(outcomeSeq, 'failed', 'failed', { reason: 'no-payment-row' });
    return;
  }
  const skip = await skipReason(run, payment, events.length === 0);
  if (skip !== null) {
    await finish(outcomeSeq, 'skipped', 'skipped', { reason: skip });
    return;
  }

  const rendered = renderConfirmation({
    workshop: deps.workshop,
    site: deps.site,
    payment,
  });
  const result = await sendWithTimeout(run, {
    to: payment.buyerEmail ?? '',
    subject: rendered.subject,
    html: rendered.html,
    text: rendered.text,
    idempotencyKey: `${EMAIL_KIND}:${sessionId}`,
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
    const [intents, events] = await Promise.all([
      deps.store.intents(),
      deps.store.events(),
    ]);
    const grouped = groupEvents(events);
    const now = deps.now();
    const chosen = pick(intents)
      .filter((intent) => {
        const { state } = foldIntent(eventsOf(grouped, intent), now);
        return state === 'due' || state === 'failed';
      })
      .slice(0, DRAIN_BATCH);
    for (const intent of chosen) {
      try {
        await attemptIntent(run, intent, eventsOf(grouped, intent));
      } catch (error) {
        deps.log({
          event: 'email-drain',
          sessionId: intent.sessionId,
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

/** Everything due, oldest first. Never throws. */
export function drainDue(deps: DrainDeps): Promise<DrainReport> {
  return drainIntents(deps, (intents) => intents);
}

/** One checkout session's confirmation, if it is due. Never throws. */
export function drainSession(
  deps: DrainDeps,
  sessionId: string,
): Promise<DrainReport> {
  return drainIntents(deps, (intents) =>
    intents.filter((intent) => intent.sessionId === sessionId),
  );
}
