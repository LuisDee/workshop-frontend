import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { DRAIN_BATCH, drainDue, drainSession } from '../../src/email/drain';
import { isSendableAddress } from '../../src/email/kinds';
import { POLICY, type EmailStore } from '../../src/email/ports';
import { ledgerView, placesTaken } from '../../src/record/derive';
import { recordEvent } from '../../src/record/ingest';
import {
  NOW_MS,
  NOW_S,
  blockNetwork,
  disputeEvent,
  openDatabase,
  refundEvent,
  sessionEvent,
  type TestDatabase,
} from './support/record';
import {
  bookingEvent,
  clock,
  d1Stack,
  drainDeps,
  eventsFor,
  fakeSender,
  memoryEmailStore,
  ORGANISERS,
  WORKSHOP,
  rowsOf,
  type Stack,
} from './support/email';
import { memoryLedger } from './support/record';

let database: TestDatabase;
let stack: Stack;

beforeAll(async () => {
  blockNetwork();
  database = await openDatabase();
}, 60_000);
afterAll(async () => {
  await database.dispose();
});
beforeEach(async () => {
  await database.reset();
  stack = d1Stack(database);
});

const BUYER = 'ana@example.com';
const sent = () => stack.sender.delivered;
const keysCalled = () => stack.sender.calls.map((call) => call.idempotencyKey);

describe('one email per paid booking', () => {
  it('sends one email for the same Stripe event delivered twice', async () => {
    await stack.pay({ sessionId: 'cs_1', eventId: 'evt_a' });
    await stack.pay({ sessionId: 'cs_1', eventId: 'evt_a' });
    await drainDue(stack.deps);
    await drainDue(stack.deps);
    expect(sent()).toHaveLength(1);
    expect(stack.sender.calls).toHaveLength(1);
    expect(sent()[0]?.to).toEqual([BUYER]);
  });

  it('sends one email for two different events of one payment', async () => {
    await stack.pay({ sessionId: 'cs_1', eventId: 'evt_a' });
    await drainSession(stack.deps, 'cs_1');
    await stack.pay({
      sessionId: 'cs_1',
      eventId: 'evt_b',
      type: 'checkout.session.async_payment_succeeded',
    });
    await drainSession(stack.deps, 'cs_1');
    await drainDue(stack.deps);
    expect(stack.sender.calls).toHaveLength(1);
    expect(sent()).toHaveLength(1);
  });

  it('sends one email when the webhook and the reconciliation both store the payment', async () => {
    await stack.pay({ sessionId: 'cs_1', eventId: 'evt_webhook' });
    const first = await drainSession(stack.deps, 'cs_1');
    const reconciled = await recordEvent(
      stack.ledger,
      bookingEvent({ sessionId: 'cs_1', eventId: 'evt_reconciled' }),
      NOW_MS,
    );
    expect(reconciled).toBe('duplicate');
    await drainDue(stack.deps);
    expect(first.sent).toBe(1);
    expect(stack.sender.calls).toHaveLength(1);
  });

  it('sends one email when the reconciliation finds the payment first and the webhook comes after', async () => {
    await stack.pay({ sessionId: 'cs_1', eventId: 'evt_reconciled' });
    await drainDue(stack.deps);
    await stack.pay({ sessionId: 'cs_1', eventId: 'evt_webhook' });
    await drainSession(stack.deps, 'cs_1');
    expect(stack.sender.calls).toHaveLength(1);
  });

  it('sends nothing more when it runs twice in a row', async () => {
    await stack.pay({ sessionId: 'cs_1' });
    const first = await drainDue(stack.deps);
    const second = await drainDue(stack.deps);
    expect(first).toEqual({
      sent: 1,
      retried: 0,
      failed: 0,
      skipped: 1,
      lost: 0,
    });
    expect(second).toEqual({
      sent: 0,
      retried: 0,
      failed: 0,
      skipped: 0,
      lost: 0,
    });
    expect(stack.sender.calls).toHaveLength(1);
  });

  it('records the claim and the send, and sends the message with the key of the session', async () => {
    await stack.pay({ sessionId: 'cs_1' });
    await drainSession(stack.deps, 'cs_1');
    expect(rowsOf(await eventsFor(stack.store, 'cs_1'))).toEqual([
      ['claimed', null],
      ['sent', null],
    ]);
    expect(keysCalled()).toEqual(['confirmation:cs_1']);
    expect((await eventsFor(stack.store, 'cs_1'))[1]?.providerId).toBe('msg_1');
  });

  it('sends one email each to two buyers', async () => {
    await stack.pay({ sessionId: 'cs_1' });
    await stack.pay({ sessionId: 'cs_2', email: 'bo@example.com' });
    await drainDue(stack.deps);
    expect(
      sent()
        .flatMap((m) => m.to)
        .sort(),
    ).toEqual([BUYER, 'bo@example.com']);
  });

  it('sends one email when two drains race on the same intent', async () => {
    await stack.pay({ sessionId: 'cs_1' });
    const reports = await Promise.all([
      drainSession(stack.deps, 'cs_1'),
      drainSession(stack.deps, 'cs_1'),
      drainDue(stack.deps),
      drainDue(stack.deps),
    ]);
    expect(stack.sender.calls).toHaveLength(1);
    expect(sent()).toHaveLength(1);
    expect(reports.reduce((n, r) => n + r.sent, 0)).toBe(1);
    expect(reports.reduce((n, r) => n + r.lost, 0)).toBe(6);
    expect(rowsOf(await eventsFor(stack.store, 'cs_1'))).toEqual([
      ['claimed', null],
      ['sent', null],
    ]);
  });
});

describe('a crash and a timeout', () => {
  it('takes over a stale claim with the same key, and the provider sends one email', async () => {
    await stack.pay({ sessionId: 'cs_1' });
    let failNext = true;
    const flaky: EmailStore = {
      ...stack.store,
      append: (event) => {
        if (failNext && event.event === 'sent') {
          failNext = false;
          return Promise.reject(new Error('the worker died'));
        }
        return stack.store.append(event);
      },
    };
    const crashed = await drainSession({ ...stack.deps, store: flaky }, 'cs_1');
    expect(crashed.sent).toBe(0);
    expect(sent()).toHaveLength(1);
    expect(rowsOf(await eventsFor(stack.store, 'cs_1'))).toEqual([
      ['claimed', null],
    ]);

    stack.time.advance(POLICY.leaseSeconds - 1);
    await drainSession(stack.deps, 'cs_1');
    expect(stack.sender.calls).toHaveLength(1);

    stack.time.advance(1);
    const takeover = await drainSession(stack.deps, 'cs_1');
    expect(takeover.sent).toBe(1);
    expect(stack.sender.calls).toHaveLength(2);
    expect(keysCalled()).toEqual(['confirmation:cs_1', 'confirmation:cs_1']);
    expect(sent()).toHaveLength(1);
    expect(rowsOf(await eventsFor(stack.store, 'cs_1'))).toEqual([
      ['claimed', null],
      ['claimed', null],
      ['sent', null],
    ]);
  });

  it('does not take over a claim that is still inside its lease', async () => {
    await stack.pay({ sessionId: 'cs_1' });
    await stack.store.append({
      sessionId: 'cs_1',
      kind: 'confirmation',
      seq: 1,
      event: 'claimed',
      at: NOW_S,
      providerId: null,
      reason: null,
    });
    stack.time.advance(POLICY.leaseSeconds - 1);
    await drainDue(stack.deps);
    expect(stack.sender.calls).toHaveLength(0);
  });

  it.each(['accepted-then-timeout', 'accepted-then-throws'] as const)(
    'sends one email when the provider accepted and the call then failed (%s), after the retry',
    async (mode) => {
      await stack.pay({ sessionId: 'cs_1' });
      stack.sender.script(mode);
      const first = await drainSession(stack.deps, 'cs_1');
      expect(first.retried).toBe(1);
      expect(sent()).toHaveLength(1);

      stack.time.advance(POLICY.backoffSeconds[0]);
      const second = await drainSession(stack.deps, 'cs_1');
      expect(second.sent).toBe(1);
      expect(stack.sender.calls).toHaveLength(2);
      expect(keysCalled()).toEqual(['confirmation:cs_1', 'confirmation:cs_1']);
      expect(sent()).toHaveLength(1);
    },
  );

  it('does not sign the message with anything that changes between attempts', async () => {
    await stack.pay({ sessionId: 'cs_1' });
    stack.sender.script('accepted-then-timeout');
    await drainSession(stack.deps, 'cs_1');
    stack.time.advance(POLICY.backoffSeconds[0] + 5000);
    await drainSession(stack.deps, 'cs_1');
    const [one, two] = stack.sender.calls;
    expect(two).toEqual(one);
  });
});

describe('who gets nothing, and the record of why', () => {
  const skipped = async (sessionId: string) =>
    rowsOf(await eventsFor(stack.store, sessionId));

  it('sends nothing for a refund that landed before the first attempt', async () => {
    await stack.pay({ sessionId: 'cs_1' });
    await recordEvent(
      stack.ledger,
      refundEvent({ paymentIntent: 'pi_cs_1' }),
      NOW_MS,
    );
    const report = await drainSession(stack.deps, 'cs_1');
    expect(stack.sender.calls).toHaveLength(0);
    expect(report.skipped).toBe(2);
    expect(await skipped('cs_1')).toEqual([
      ['claimed', null],
      ['skipped', 'refunded'],
    ]);
  });

  it('sends nothing for a dispute', async () => {
    await stack.pay({ sessionId: 'cs_1' });
    await recordEvent(
      stack.ledger,
      disputeEvent({ paymentIntent: 'pi_cs_1' }),
      NOW_MS,
    );
    await drainSession(stack.deps, 'cs_1');
    expect(stack.sender.calls).toHaveLength(0);
    expect(await skipped('cs_1')).toEqual([
      ['claimed', null],
      ['skipped', 'disputed'],
    ]);
  });

  it('still sends after a part refund', async () => {
    await stack.pay({ sessionId: 'cs_1' });
    await recordEvent(
      stack.ledger,
      refundEvent({ paymentIntent: 'pi_cs_1', amount: 1000 }),
      NOW_MS,
    );
    await drainSession(stack.deps, 'cs_1');
    expect(sent()).toHaveLength(1);
  });

  it('stops the email when a refund lands between two attempts', async () => {
    await stack.pay({ sessionId: 'cs_1' });
    stack.sender.script({ ok: false, retryable: true, reason: 'http-503' });
    await drainSession(stack.deps, 'cs_1');
    await recordEvent(
      stack.ledger,
      refundEvent({ paymentIntent: 'pi_cs_1' }),
      NOW_MS,
    );
    stack.time.advance(POLICY.backoffSeconds[0]);
    await drainSession(stack.deps, 'cs_1');
    expect(sent()).toHaveLength(0);
    expect(await skipped('cs_1')).toEqual([
      ['claimed', null],
      ['retry', 'http-503'],
      ['claimed', null],
      ['skipped', 'refunded'],
    ]);
  });

  it.each([
    ['another label', { workshop: 'some-other-workshop' }],
    ['no label', { workshop: null }],
    ['setup mode', { mode: 'setup' }],
  ] as const)(
    'sends nothing for a payment with %s: it is another product',
    async (_name, extra) => {
      await stack.pay({ sessionId: 'cs_1', ...extra });
      await drainSession(stack.deps, 'cs_1');
      expect(stack.sender.calls).toHaveLength(0);
      expect(await skipped('cs_1')).toEqual([
        ['claimed', null],
        ['skipped', 'other-product'],
      ]);
    },
  );

  it('sends nothing for a payment older than the age limit, and sends at the limit', async () => {
    await stack.pay({
      sessionId: 'cs_old',
      created: NOW_S - POLICY.maxAgeSeconds - 1,
    });
    await stack.pay({
      sessionId: 'cs_edge',
      created: NOW_S - POLICY.maxAgeSeconds,
    });
    await drainDue(stack.deps);
    expect(sent().flatMap((m) => m.to)).toEqual([BUYER]);
    expect(await skipped('cs_old')).toEqual([
      ['claimed', null],
      ['skipped', 'too-old'],
    ]);
    expect(await skipped('cs_edge')).toEqual([
      ['claimed', null],
      ['sent', null],
    ]);
  });

  it('still sends for a payment the reconciliation stores late, inside the age limit', async () => {
    const created = NOW_S - POLICY.maxAgeSeconds + 3600;
    await stack.pay({ sessionId: 'cs_late', created });
    await drainDue(stack.deps);
    expect(sent()).toHaveLength(1);
  });

  it('does not call a retry too old, only a first attempt', async () => {
    await stack.pay({
      sessionId: 'cs_1',
      created: NOW_S - POLICY.maxAgeSeconds + POLICY.backoffSeconds[0] / 2,
    });
    stack.sender.script({ ok: false, retryable: true, reason: 'http-503' });
    await drainSession(stack.deps, 'cs_1');
    stack.time.advance(POLICY.backoffSeconds[0]);
    await drainSession(stack.deps, 'cs_1');
    expect(sent()).toHaveLength(1);
  });

  it('sends nothing for a payment with no address', async () => {
    await stack.pay({ sessionId: 'cs_1', email: null });
    await drainSession(stack.deps, 'cs_1');
    expect(stack.sender.calls).toHaveLength(0);
    expect(await skipped('cs_1')).toEqual([
      ['claimed', null],
      ['skipped', 'no-address'],
    ]);
  });

  it('sends nothing for an address that is not one address, and records invalid-address', async () => {
    await stack.pay({
      sessionId: 'cs_1',
      email: 'ana@example.com,bo@example.com',
    });
    await drainSession(stack.deps, 'cs_1');
    expect(stack.sender.calls).toHaveLength(0);
    expect(await skipped('cs_1')).toEqual([
      ['claimed', null],
      ['skipped', 'invalid-address'],
    ]);
  });

  it('decides the reason in order: another product before too old before refunded before the address', async () => {
    await stack.pay({
      sessionId: 'cs_1',
      email: null,
      workshop: 'other',
      created: NOW_S - POLICY.maxAgeSeconds - 1,
    });
    await stack.pay({
      sessionId: 'cs_2',
      email: null,
      created: NOW_S - POLICY.maxAgeSeconds - 1,
    });
    await stack.pay({ sessionId: 'cs_3', email: null });
    await recordEvent(
      stack.ledger,
      refundEvent({ paymentIntent: 'pi_cs_3' }),
      NOW_MS,
    );
    await stack.pay({ sessionId: 'cs_4', email: null });
    await drainDue(stack.deps);
    expect((await skipped('cs_1'))[1]).toEqual(['skipped', 'other-product']);
    expect((await skipped('cs_2'))[1]).toEqual(['skipped', 'too-old']);
    expect((await skipped('cs_3'))[1]).toEqual(['skipped', 'refunded']);
    expect((await skipped('cs_4'))[1]).toEqual(['skipped', 'no-address']);
  });
});

describe('the address check', () => {
  it.each([
    'ana@example.com',
    'ana.b+tag@mail.example.co',
    'ana@sub-domain.example.com',
  ])('lets %s through', (address) => {
    expect(isSendableAddress(address)).toBe(true);
  });

  it.each([
    '',
    'ana',
    'ana@',
    '@example.com',
    'ana@example',
    'ana@@example.com',
    'a@b@example.com',
    'ana @example.com',
    'ana@exa mple.com',
    'ana@example.com ',
    'ana@example.com\nBcc: bo@example.com',
    'ana@example.com\r',
    'ana\t@example.com',
    'ana\u0000@example.com',
    'ana@example.com,bo@example.com',
    'ana@example.com;bo@example.com',
    '<ana@example.com>',
    'Ana <ana@example.com>',
    '"ana"@example.com',
    'ana@.example.com',
    'ana@example..com',
    'ana@example.com.',
    `${'a'.repeat(250)}@example.com`,
    `${'a'.repeat(65)}@example.com`,
  ])('refuses %j', (address) => {
    expect(isSendableAddress(address)).toBe(false);
  });
});

describe('a failure from the provider', () => {
  const log = async () => rowsOf(await eventsFor(stack.store, 'cs_1'));

  it('is final at once when the provider will never accept it', async () => {
    await stack.pay({ sessionId: 'cs_1' });
    stack.sender.script({ ok: false, retryable: false, reason: 'http-422' });
    const report = await drainSession(stack.deps, 'cs_1');
    expect(report.failed).toBe(1);
    expect(await log()).toEqual([
      ['claimed', null],
      ['failed', 'http-422'],
    ]);
    stack.time.advance(10 * POLICY.retryWindowSeconds);
    await drainDue(stack.deps);
    expect(stack.sender.calls).toHaveLength(1);
  });

  it('waits the backoff after each retryable failure and is not tried early', async () => {
    await stack.pay({ sessionId: 'cs_1' });
    stack.sender.script({ ok: false, retryable: true, reason: 'http-503' });
    await drainDue(stack.deps);
    expect(stack.sender.calls).toHaveLength(1);

    stack.time.advance(POLICY.backoffSeconds[0] - 1);
    const early = await drainDue(stack.deps);
    expect(early.retried + early.sent + early.lost).toBe(0);
    expect(stack.sender.calls).toHaveLength(1);

    stack.time.advance(1);
    await drainDue(stack.deps);
    expect(stack.sender.calls).toHaveLength(2);
    expect(sent()).toHaveLength(1);
  });

  it('fails after the last attempt, with every reason kept', async () => {
    await stack.pay({ sessionId: 'cs_1' });
    const reasons = ['http-500', 'http-503', 'timeout', 'http-429', 'http-502'];
    stack.sender.script(
      ...reasons.map((reason) => ({
        ok: false as const,
        retryable: true,
        reason,
      })),
    );
    for (let attempt = 0; attempt < POLICY.maxAttempts; attempt += 1) {
      await drainDue(stack.deps);
      stack.time.advance(POLICY.backoffSeconds[attempt] ?? 3600);
    }
    expect(await log()).toEqual([
      ['claimed', null],
      ['retry', 'http-500'],
      ['claimed', null],
      ['retry', 'http-503'],
      ['claimed', null],
      ['retry', 'timeout'],
      ['claimed', null],
      ['retry', 'http-429'],
      ['claimed', null],
      ['failed', 'http-502'],
    ]);
    stack.time.advance(10 * POLICY.retryWindowSeconds);
    await drainDue(stack.deps);
    expect(stack.sender.calls).toHaveLength(POLICY.maxAttempts);
  });

  it('succeeds on the last attempt', async () => {
    await stack.pay({ sessionId: 'cs_1' });
    stack.sender.script(
      ...Array.from({ length: POLICY.maxAttempts - 1 }, () => ({
        ok: false as const,
        retryable: true,
        reason: 'http-503',
      })),
    );
    for (let attempt = 0; attempt < POLICY.maxAttempts; attempt += 1) {
      await drainDue(stack.deps);
      stack.time.advance(POLICY.backoffSeconds[attempt] ?? 3600);
    }
    expect(sent()).toHaveLength(1);
    expect((await log()).at(-1)).toEqual(['sent', null]);
  });

  it('starts nothing after the retry window and records why', async () => {
    await stack.pay({ sessionId: 'cs_1' });
    stack.sender.script({ ok: false, retryable: true, reason: 'http-503' });
    await drainDue(stack.deps);
    stack.time.advance(POLICY.retryWindowSeconds + 1);
    const report = await drainDue(stack.deps);
    expect(report.failed).toBe(1);
    expect(stack.sender.calls).toHaveLength(1);
    expect(await log()).toEqual([
      ['claimed', null],
      ['retry', 'http-503'],
      ['failed', 'retry-window'],
    ]);
  });

  it('is retried, not lost, when the sender throws against its contract', async () => {
    await stack.pay({ sessionId: 'cs_1' });
    stack.sender.script('accepted-then-throws');
    await drainDue(stack.deps);
    expect((await log())[1]).toEqual(['retry', 'sender-threw']);
  });

  it('keeps a reason that is not a short code out of the record', async () => {
    await stack.pay({ sessionId: 'cs_1' });
    stack.sender.script({
      ok: false,
      retryable: false,
      reason: `rejected ${BUYER}`,
    });
    await drainDue(stack.deps);
    expect((await log())[1]).toEqual(['failed', 'provider-error']);
  });
});

describe('a provider that never answers', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('counts as a timeout at the send limit and the next run goes on', async () => {
    vi.useFakeTimers();
    const store = memoryEmailStore();
    const ledger = memoryLedger();
    const sender = fakeSender();
    const time = clock();
    const deps = drainDeps({ store, ledger, sender }, time);
    await recordEvent(ledger, bookingEvent({ sessionId: 'cs_1' }), NOW_MS);
    store.addIntent('cs_1');
    await recordEvent(
      ledger,
      bookingEvent({ sessionId: 'cs_2', email: 'bo@example.com' }),
      NOW_MS,
    );
    store.addIntent('cs_2');
    sender.script('never-answers');

    const running = drainDue(deps);
    await vi.advanceTimersByTimeAsync(POLICY.sendTimeoutMs);
    const report = await running;

    expect(report).toMatchObject({ retried: 1, sent: 1 });
    expect(
      store.log.map((row) => [row.sessionId, row.event, row.reason]),
    ).toEqual([
      ['cs_1', 'claimed', null],
      ['cs_1', 'retry', 'timeout'],
      ['cs_2', 'claimed', null],
      ['cs_2', 'sent', null],
    ]);
  });
});

describe('the drain never throws', () => {
  it('logs and returns an empty report when the store cannot be read', async () => {
    const broken: EmailStore = {
      intents: () => Promise.reject(new Error(`no table for ${BUYER}`)),
      events: () => Promise.resolve([]),
      append: (event) => stack.store.append(event),
    };
    const report = await drainDue({ ...stack.deps, store: broken });
    expect(report).toEqual({
      sent: 0,
      retried: 0,
      failed: 0,
      skipped: 0,
      lost: 0,
    });
    expect(JSON.stringify(stack.logs)).toContain('error');
    expect(JSON.stringify(stack.logs)).not.toContain(BUYER);
  });

  it('goes on to the next intent when one fails', async () => {
    await stack.pay({ sessionId: 'cs_1' });
    await stack.pay({ sessionId: 'cs_2', email: 'bo@example.com' });
    const failing: EmailStore = {
      ...stack.store,
      append: (event) =>
        event.sessionId === 'cs_1'
          ? Promise.reject(new Error('disk'))
          : stack.store.append(event),
    };
    const report = await drainDue({ ...stack.deps, store: failing });
    expect(report.sent).toBe(1);
    expect(sent().flatMap((m) => m.to)).toEqual(['bo@example.com']);
  });

  it('logs the session id and an outcome, and never an address, a name or a key', async () => {
    await stack.pay({
      sessionId: 'cs_1',
      name: 'Zed Mallory',
      instagram: '@zed.mallory',
    });
    stack.sender.script({ ok: false, retryable: true, reason: 'http-503' });
    await drainDue(stack.deps);
    stack.time.advance(POLICY.backoffSeconds[0]);
    await drainDue(stack.deps);
    const text = JSON.stringify(stack.logs);
    expect(stack.logs.length).toBeGreaterThan(0);
    for (const line of stack.logs) {
      expect(line).toMatchObject({ event: 'email-drain', sessionId: 'cs_1' });
      expect(line).toHaveProperty('outcome');
    }
    expect(text).not.toMatch(/example\.com|Mallory|zed|confirmation:cs_1/i);
  });
});

describe('a batch', () => {
  it('starts at most one batch per run, and the next run takes the rest', async () => {
    const total = DRAIN_BATCH + 3;
    for (let i = 0; i < total; i += 1) {
      await stack.pay({ sessionId: `cs_${String(i).padStart(3, '0')}` });
    }
    const first = await drainDue(stack.deps);
    expect(first.sent).toBe(DRAIN_BATCH);
    const second = await drainDue(stack.deps);
    expect(second.sent).toBe(3);
    expect(sent()).toHaveLength(total);
    expect(new Set(keysCalled()).size).toBe(total);
  });

  it('does not spend a batch slot on a finished failure, so a newer payment still gets its email', async () => {
    for (let i = 0; i < DRAIN_BATCH; i += 1) {
      await stack.pay({ sessionId: `cs_old_${String(i).padStart(3, '0')}` });
      stack.sender.script({ ok: false, retryable: false, reason: 'http-403' });
    }
    const first = await drainDue(stack.deps);
    expect(first.failed).toBe(DRAIN_BATCH);
    await stack.pay({ sessionId: 'cs_new', email: 'late@example.com' });
    const second = await drainDue(stack.deps);
    expect(second.sent).toBe(1);
    expect(sent().flatMap((m) => m.to)).toEqual(['late@example.com']);
  });

  it('drains one session and leaves the others alone', async () => {
    await stack.pay({ sessionId: 'cs_1' });
    await stack.pay({ sessionId: 'cs_2', email: 'bo@example.com' });
    await drainSession(stack.deps, 'cs_2');
    expect(sent().flatMap((m) => m.to)).toEqual(['bo@example.com']);
    expect(await eventsFor(stack.store, 'cs_1')).toEqual([]);
  });
});

describe('the booking notice to the organisers', () => {
  const ORGANISER_LIST: string[] = [...ORGANISERS];
  const confirmations = () =>
    stack.sender.calls.filter((c) =>
      c.idempotencyKey.startsWith('confirmation:'),
    );
  const notices = () =>
    stack.sender.calls.filter((c) =>
      c.idempotencyKey.startsWith('organiser-notice:'),
    );
  const noticeLog = async (sessionId: string) =>
    rowsOf(await eventsFor(stack.store, sessionId, 'organiser-notice'));
  const bookingAt = (n: number) => ({
    sessionId: `cs_${String(n)}`,
    email: `buyer${String(n)}@example.com`,
    created: NOW_S - 10_000 + n * 100,
  });
  const view = async () =>
    ledgerView(await stack.ledger.all(), {
      linkIds: [],
      workshop: WORKSHOP.stripeLookupKey,
    });

  beforeEach(() => {
    stack = d1Stack(database, ORGANISERS);
  });

  it('sends one confirmation to the buyer and one notice to the organisers, however often it runs', async () => {
    await stack.pay({ sessionId: 'cs_1', eventId: 'evt_webhook' });
    await drainSession(stack.deps, 'cs_1');
    await stack.pay({
      sessionId: 'cs_1',
      eventId: 'evt_reconciled',
      type: 'checkout.session.async_payment_succeeded',
    });
    await drainSession(stack.deps, 'cs_1');
    await drainDue(stack.deps);
    await drainDue(stack.deps);
    expect(confirmations()).toHaveLength(1);
    expect(notices()).toHaveLength(1);
    expect(confirmations()[0]?.to).toEqual([BUYER]);
    expect(notices()[0]?.to).toEqual(ORGANISER_LIST);
    expect(notices()[0]?.idempotencyKey).toBe('organiser-notice:cs_1');
    expect(confirmations()[0]?.idempotencyKey).toBe('confirmation:cs_1');
  });

  it('never sends the notice to the buyer or the confirmation to an organiser', async () => {
    await stack.pay({ sessionId: 'cs_1' });
    await stack.pay({ sessionId: 'cs_2', email: 'bo@example.com' });
    await drainDue(stack.deps);
    for (const call of notices()) {
      expect(call.to).toEqual(ORGANISER_LIST);
      expect(call.to).not.toContain(BUYER);
      expect(call.to).not.toContain('bo@example.com');
    }
    for (const call of confirmations()) {
      expect(call.to).toHaveLength(1);
      for (const organiser of ORGANISER_LIST) {
        expect(call.to).not.toContain(organiser);
      }
    }
    expect(notices()).toHaveLength(2);
    expect(confirmations()).toHaveLength(2);
  });

  it('keeps the buyer address out of the notice, the subject, the html and the text', async () => {
    await stack.pay({ sessionId: 'cs_1', email: 'zoe.secret@example.com' });
    await drainDue(stack.deps);
    expect(notices()).toHaveLength(1);
    const [notice] = notices();
    const everything = `${notice?.subject ?? ''}${notice?.html ?? ''}${notice?.text ?? ''}`;
    expect(everything).not.toContain('zoe.secret');
  });

  it('records its own claim and send, apart from the confirmation', async () => {
    await stack.pay({ sessionId: 'cs_1' });
    await drainSession(stack.deps, 'cs_1');
    expect(await noticeLog('cs_1')).toEqual([
      ['claimed', null],
      ['sent', null],
    ]);
    expect(rowsOf(await eventsFor(stack.store, 'cs_1'))).toEqual([
      ['claimed', null],
      ['sent', null],
    ]);
  });

  it('says Booking N of C in the subject and the body, with C from the content file', async () => {
    await stack.pay(bookingAt(1));
    await stack.pay(bookingAt(2));
    await drainDue(stack.deps);
    const bySession = (n: number) =>
      notices().find(
        (c) => c.idempotencyKey === `organiser-notice:cs_${String(n)}`,
      );
    const capacity = String(WORKSHOP.capacity);
    expect(bySession(1)?.subject).toBe(
      `Booking 1 of ${capacity}: ${WORKSHOP.title}`,
    );
    expect(bySession(2)?.subject).toBe(
      `Booking 2 of ${capacity}: ${WORKSHOP.title}`,
    );
    expect(bySession(2)?.text).toContain(`Booking 2 of ${capacity}`);
    expect(bySession(2)?.html).toContain(`Booking 2 of ${capacity}`);
  });

  it('numbers the real bookings around a free test booking 1 and 2, and still tells the organisers about the test', async () => {
    await recordEvent(stack.ledger, bookingEvent(bookingAt(1)), NOW_MS);
    const free = sessionEvent({
      sessionId: 'cs_free',
      paymentStatus: 'no_payment_required',
      paymentIntent: null,
      amount: 0,
      workshop: WORKSHOP.stripeLookupKey,
      created: NOW_S - 10_000 + 150,
    });
    expect(await recordEvent(stack.ledger, free, NOW_MS + 1)).toBe('inserted');
    await recordEvent(stack.ledger, bookingEvent(bookingAt(2)), NOW_MS + 2);
    await drainDue(stack.deps);
    const noticeOf = (id: string) =>
      notices().find((c) => c.idempotencyKey === `organiser-notice:${id}`);
    const capacity = String(WORKSHOP.capacity);
    expect(noticeOf('cs_1')?.subject).toBe(
      `Booking 1 of ${capacity}: ${WORKSHOP.title}`,
    );
    expect(noticeOf('cs_2')?.subject).toBe(
      `Booking 2 of ${capacity}: ${WORKSHOP.title}`,
    );
    expect(noticeOf('cs_free')?.subject).toMatch(
      /test booking, holds no place/i,
    );
  });

  it('gives the same number on a late send, after an earlier booking was refunded, and counts places from the attendee list', async () => {
    await stack.pay(bookingAt(1));
    await stack.pay(bookingAt(2));
    await stack.pay(bookingAt(3));
    await drainSession(stack.deps, 'cs_1');
    await recordEvent(
      stack.ledger,
      refundEvent({ paymentIntent: 'pi_cs_2', created: NOW_S - 5 }),
      NOW_MS,
    );
    await stack.pay(bookingAt(4));
    await drainSession(stack.deps, 'cs_3');
    await drainSession(stack.deps, 'cs_4');
    const text = (n: number) =>
      notices().find(
        (c) => c.idempotencyKey === `organiser-notice:cs_${String(n)}`,
      )?.text ?? '';
    expect(text(3)).toContain(`Booking 3 of ${String(WORKSHOP.capacity)}`);
    expect(text(4)).toContain(`Booking 4 of ${String(WORKSHOP.capacity)}`);
    const taken = placesTaken(await view());
    expect(taken).toBe(3);
    expect(text(4)).toContain(`${String(taken)} places taken now`);
    expect(text(3)).toContain(`${String(taken)} places taken now`);
    expect(notices().map((c) => c.idempotencyKey)).toEqual([
      'organiser-notice:cs_1',
      'organiser-notice:cs_3',
      'organiser-notice:cs_4',
    ]);
  });

  it('gives a retry the same number as the first try', async () => {
    await stack.pay(bookingAt(1));
    await stack.pay(bookingAt(2));
    stack.sender.script(
      { ok: true, providerId: 'c1' },
      { ok: false, retryable: true, reason: 'http-503' },
    );
    await drainSession(stack.deps, 'cs_2');
    await stack.pay(bookingAt(3));
    stack.time.advance(POLICY.backoffSeconds[0]);
    await drainSession(stack.deps, 'cs_2');
    const sentNotices = notices().filter(
      (c) => c.idempotencyKey === 'organiser-notice:cs_2',
    );
    expect(sentNotices).toHaveLength(2);
    expect(sentNotices[0]?.subject).toBe(sentNotices[1]?.subject);
    expect(sentNotices[1]?.subject).toContain('Booking 2 of');
    expect(await noticeLog('cs_2')).toEqual([
      ['claimed', null],
      ['retry', 'http-503'],
      ['claimed', null],
      ['sent', null],
    ]);
  });

  it('does not delay or fail the confirmation when the notice fails or retries', async () => {
    await stack.pay({ sessionId: 'cs_1' });
    stack.sender.script(
      { ok: true, providerId: 'c1' },
      { ok: false, retryable: true, reason: 'http-503' },
    );
    const first = await drainSession(stack.deps, 'cs_1');
    expect(first).toMatchObject({ sent: 1, retried: 1, failed: 0 });
    expect(rowsOf(await eventsFor(stack.store, 'cs_1'))).toEqual([
      ['claimed', null],
      ['sent', null],
    ]);
    stack.time.advance(POLICY.backoffSeconds[0]);
    await drainSession(stack.deps, 'cs_1');
    expect(confirmations()).toHaveLength(1);
    expect(notices()).toHaveLength(2);
    expect((await noticeLog('cs_1')).at(-1)).toEqual(['sent', null]);
  });

  it('does not delay or fail the notice when the confirmation fails or retries', async () => {
    await stack.pay({ sessionId: 'cs_1' });
    stack.sender.script({ ok: false, retryable: true, reason: 'http-503' });
    const first = await drainSession(stack.deps, 'cs_1');
    expect(first).toMatchObject({ sent: 1, retried: 1, failed: 0 });
    expect(await noticeLog('cs_1')).toEqual([
      ['claimed', null],
      ['sent', null],
    ]);
    stack.time.advance(POLICY.backoffSeconds[0]);
    await drainSession(stack.deps, 'cs_1');
    expect(notices()).toHaveLength(1);
    expect(confirmations()).toHaveLength(2);
    expect(rowsOf(await eventsFor(stack.store, 'cs_1')).at(-1)).toEqual([
      'sent',
      null,
    ]);
  });

  it.each(['accepted-then-throws', 'accepted-then-timeout'] as const)(
    'delivers the notice once when the provider took it and the call still failed (%s)',
    async (script) => {
      await stack.pay({ sessionId: 'cs_1' });
      stack.sender.script({ ok: true, providerId: 'c1' }, script);
      await drainSession(stack.deps, 'cs_1');
      stack.time.advance(POLICY.backoffSeconds[0]);
      await drainSession(stack.deps, 'cs_1');
      expect(notices()).toHaveLength(2);
      expect(new Set(notices().map((c) => c.idempotencyKey)).size).toBe(1);
      expect(
        stack.sender.delivered.filter((m) =>
          m.idempotencyKey.startsWith('organiser-notice:'),
        ),
      ).toHaveLength(1);
      expect((await noticeLog('cs_1')).at(-1)).toEqual(['sent', null]);
    },
  );

  it('lets a notice that failed for good leave the confirmation sent', async () => {
    await stack.pay({ sessionId: 'cs_1' });
    stack.sender.script(
      { ok: true, providerId: 'c1' },
      { ok: false, retryable: false, reason: 'http-403' },
    );
    await drainSession(stack.deps, 'cs_1');
    expect(await noticeLog('cs_1')).toEqual([
      ['claimed', null],
      ['failed', 'http-403'],
    ]);
    expect(confirmations()).toHaveLength(1);
    expect(rowsOf(await eventsFor(stack.store, 'cs_1')).at(-1)).toEqual([
      'sent',
      null,
    ]);
  });

  it.each([
    ['confirmation', 'organiser-notice'],
    ['organiser-notice', 'confirmation'],
  ] as const)(
    'sends the %s after the %s crashed inside the drain',
    async (crashing, other) => {
      await stack.pay({ sessionId: 'cs_1' });
      const flaky: EmailStore = {
        ...stack.store,
        append: (event) =>
          event.kind === crashing
            ? Promise.reject(new Error('disk full'))
            : stack.store.append(event),
      };
      await drainSession({ ...stack.deps, store: flaky }, 'cs_1');
      const prefix = `${other}:`;
      expect(
        stack.sender.calls.filter((c) => c.idempotencyKey.startsWith(prefix)),
      ).toHaveLength(1);
      expect(
        stack.logs.some(
          (line) => line.outcome === 'error' && line.kind === crashing,
        ),
      ).toBe(true);
    },
  );

  it('sends nothing, fails nothing, and writes a skipped row when no organiser is set', async () => {
    stack = d1Stack(database);
    await stack.pay({ sessionId: 'cs_1' });
    const report = await drainSession(stack.deps, 'cs_1');
    expect(report).toMatchObject({ sent: 1, skipped: 1, failed: 0, lost: 0 });
    expect(notices()).toHaveLength(0);
    expect(confirmations()).toHaveLength(1);
    expect(await noticeLog('cs_1')).toEqual([
      ['claimed', null],
      ['skipped', 'no-recipients'],
    ]);
    await drainDue(stack.deps);
    expect(stack.sender.calls).toHaveLength(1);
  });

  it('never sends a notice for a booking that predates the notice', async () => {
    await stack.pay({ sessionId: 'cs_1' });
    await stack.store.append({
      sessionId: 'cs_1',
      kind: 'organiser-notice',
      seq: 1,
      event: 'skipped',
      at: NOW_S,
      providerId: null,
      reason: 'before-notice',
    });
    await drainDue(stack.deps);
    stack.time.advance(POLICY.retryWindowSeconds * 4);
    await drainDue(stack.deps);
    expect(notices()).toHaveLength(0);
    expect(confirmations()).toHaveLength(1);
  });

  it('skips a notice for a payment older than 48 hours, and sends at 48 hours', async () => {
    await stack.pay({
      sessionId: 'cs_old',
      created: NOW_S - POLICY.maxAgeSeconds - 1,
    });
    await stack.pay({
      sessionId: 'cs_edge',
      created: NOW_S - POLICY.maxAgeSeconds,
    });
    await drainDue(stack.deps);
    expect(await noticeLog('cs_old')).toEqual([
      ['claimed', null],
      ['skipped', 'too-old'],
    ]);
    expect(notices().map((c) => c.idempotencyKey)).toEqual([
      'organiser-notice:cs_edge',
    ]);
    expect(confirmations()).toHaveLength(1);
  });

  it('skips a notice for a refund, a dispute and another product', async () => {
    await stack.pay({ sessionId: 'cs_refunded' });
    await stack.pay({ sessionId: 'cs_disputed' });
    await stack.pay({ sessionId: 'cs_other', workshop: 'a-lesson' });
    await recordEvent(
      stack.ledger,
      refundEvent({ paymentIntent: 'pi_cs_refunded' }),
      NOW_MS,
    );
    await recordEvent(
      stack.ledger,
      disputeEvent({ paymentIntent: 'pi_cs_disputed' }),
      NOW_MS,
    );
    await drainDue(stack.deps);
    expect(notices()).toHaveLength(0);
    expect(await noticeLog('cs_refunded')).toEqual([
      ['claimed', null],
      ['skipped', 'refunded'],
    ]);
    expect(await noticeLog('cs_disputed')).toEqual([
      ['claimed', null],
      ['skipped', 'disputed'],
    ]);
    expect(await noticeLog('cs_other')).toEqual([
      ['claimed', null],
      ['skipped', 'other-product'],
    ]);
  });

  it('takes a batch of notices and a batch of confirmations in one run', async () => {
    for (let i = 0; i < DRAIN_BATCH + 2; i += 1) {
      await stack.pay({ sessionId: `cs_${String(i).padStart(3, '0')}` });
    }
    const first = await drainDue(stack.deps);
    expect(first.sent).toBe(DRAIN_BATCH * 2);
    expect(confirmations()).toHaveLength(DRAIN_BATCH);
    expect(notices()).toHaveLength(DRAIN_BATCH);
  });

  it('logs the kind, the session and an outcome, and never an address', async () => {
    await stack.pay({ sessionId: 'cs_1', name: 'Zed Mallory' });
    await drainDue(stack.deps);
    const text = JSON.stringify(stack.logs);
    expect(stack.logs.some((line) => line.kind === 'organiser-notice')).toBe(
      true,
    );
    expect(text).not.toMatch(/example\.com|steph|deja|Mallory/i);
  });
});
