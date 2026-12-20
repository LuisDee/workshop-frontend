import { fc, test } from '@fast-check/vitest';
import { describe, expect, it } from 'vitest';
import {
  EMAIL_EVENTS,
  EMAIL_KIND,
  POLICY,
  type EmailEvent,
  type EmailLogEvent,
  type Intent,
} from '../../src/email/ports';
import { countsFor, foldIntent } from '../../src/email/state';

const ev = (
  seq: number,
  event: EmailEvent,
  at: number,
  reason: string | null = null,
  sessionId = 'cs_1',
): EmailLogEvent => ({
  sessionId,
  kind: EMAIL_KIND,
  seq,
  event,
  at,
  providerId: event === 'sent' ? 'msg_1' : null,
  reason,
});

const T = 1_000_000;

describe('the state of one email', () => {
  it('is due, as attempt 1 at seq 1, with no rows', () => {
    expect(foldIntent([], T)).toEqual({ state: 'due', nextSeq: 1, attempt: 1 });
  });

  describe('with a claim and no outcome', () => {
    it('is in flight until the lease ends', () => {
      const claim = [ev(1, 'claimed', T)];
      expect(foldIntent(claim, T + POLICY.leaseSeconds - 1)).toEqual({
        state: 'in_flight',
        until: T + POLICY.leaseSeconds,
      });
    });

    it('is due again once the lease has ended, as the next attempt at the next seq', () => {
      const claim = [ev(1, 'claimed', T)];
      expect(foldIntent(claim, T + POLICY.leaseSeconds)).toEqual({
        state: 'due',
        nextSeq: 2,
        attempt: 2,
      });
    });
  });

  describe('after a retryable failure', () => {
    it.each(POLICY.backoffSeconds.map((wait, i) => [i + 1, wait] as const))(
      'waits the backoff after failure %i, then is due for the next attempt',
      (failures, wait) => {
        const log: EmailLogEvent[] = [];
        for (let i = 1; i <= failures; i += 1) {
          log.push(ev(2 * i - 1, 'claimed', T + i), ev(2 * i, 'retry', T + i));
        }
        const failedAt = T + failures;
        expect(foldIntent(log, failedAt + wait - 1)).toEqual({
          state: 'waiting',
          until: failedAt + wait,
        });
        expect(foldIntent(log, failedAt + wait)).toEqual({
          state: 'due',
          nextSeq: 2 * failures + 1,
          attempt: failures + 1,
        });
      },
    );
  });

  describe('when the attempts are used up', () => {
    const used = (): EmailLogEvent[] => {
      const log: EmailLogEvent[] = [];
      for (let i = 1; i < POLICY.maxAttempts; i += 1) {
        log.push(ev(2 * i - 1, 'claimed', T + i), ev(2 * i, 'retry', T + i));
      }
      return log;
    };

    it('is still due for the last attempt after the fourth failure', () => {
      expect(foldIntent(used(), T + 3600 + 10)).toMatchObject({
        state: 'due',
        attempt: POLICY.maxAttempts,
      });
    });

    it('reads as failed, not yet written, when the last attempt left a stale claim', () => {
      const log = [...used(), ev(2 * POLICY.maxAttempts - 1, 'claimed', T + 5)];
      expect(foldIntent(log, T + 5 + POLICY.leaseSeconds)).toEqual({
        state: 'failed',
        recorded: false,
        reason: 'attempts-exhausted',
        nextSeq: 2 * POLICY.maxAttempts,
        attempts: POLICY.maxAttempts,
      });
    });

    it('stays in flight while the last claim is fresh', () => {
      const log = [...used(), ev(2 * POLICY.maxAttempts - 1, 'claimed', T + 5)];
      expect(foldIntent(log, T + 6).state).toBe('in_flight');
    });
  });

  describe('the retry window', () => {
    const log = [ev(1, 'claimed', T), ev(2, 'retry', T + 1, 'http-503')];

    it('lets a retry start at the end of the window', () => {
      expect(foldIntent(log, T + POLICY.retryWindowSeconds).state).toBe('due');
    });

    it('starts nothing after the window and reads as failed, not yet written', () => {
      expect(foldIntent(log, T + POLICY.retryWindowSeconds + 1)).toEqual({
        state: 'failed',
        recorded: false,
        reason: 'retry-window',
        nextSeq: 3,
        attempts: 1,
      });
    });

    it('counts the window from the first claim, not the last', () => {
      const later = [
        ev(1, 'claimed', T),
        ev(2, 'retry', T + 1),
        ev(3, 'claimed', T + POLICY.retryWindowSeconds),
        ev(4, 'retry', T + POLICY.retryWindowSeconds),
      ];
      expect(
        foldIntent(later, T + POLICY.retryWindowSeconds + 3600).state,
      ).toBe('failed');
    });

    it('never ends a stored final state', () => {
      const sent = [ev(1, 'claimed', T), ev(2, 'sent', T)];
      expect(foldIntent(sent, T + 10 * POLICY.retryWindowSeconds).state).toBe(
        'sent',
      );
    });
  });

  describe('a final row', () => {
    it.each([
      ['sent', { state: 'sent', providerId: 'msg_1' }],
      ['skipped', { state: 'skipped', reason: 'refunded' }],
    ] as const)('%s ends it', (event, expected) => {
      const log = [ev(1, 'claimed', T), ev(2, event, T, 'refunded')];
      expect(foldIntent(log, T + 99_999)).toEqual(expected);
    });

    it('failed ends it, written, with the reason kept', () => {
      const log = [ev(1, 'claimed', T), ev(2, 'failed', T, 'http-422')];
      expect(foldIntent(log, T + 99_999)).toEqual({
        state: 'failed',
        recorded: true,
        reason: 'http-422',
        nextSeq: 3,
        attempts: 1,
      });
    });
  });

  it('does not depend on the order the rows arrive in', () => {
    const log = [
      ev(1, 'claimed', T),
      ev(2, 'retry', T + 1),
      ev(3, 'claimed', T + 100),
    ];
    expect(foldIntent([...log].reverse(), T + 101)).toEqual(
      foldIntent(log, T + 101),
    );
  });
});

const eventArb = fc.record({
  event: fc.constantFrom(...EMAIL_EVENTS),
  at: fc.integer({ min: 0, max: 100_000 }),
  reason: fc.constantFrom(null, 'http-503', 'timeout'),
});
const logArb = fc
  .array(eventArb, { maxLength: 12 })
  .map((rows) =>
    rows.map((row, i) => ev(i + 1, row.event, row.at, row.reason)),
  );
const nowArb = fc.integer({ min: 0, max: 400_000 });

const finalArb = fc.constantFrom(...(['sent', 'skipped', 'failed'] as const));

describe('the state of one email, for any log', () => {
  test.prop([logArb, nowArb])('does not depend on row order', (log, now) => {
    expect(foldIntent([...log].reverse(), now)).toEqual(foldIntent(log, now));
  });

  test.prop([logArb, nowArb])(
    'takes the seq after the last row and counts attempts from claims',
    (log, now) => {
      const state = foldIntent(log, now);
      const claims = log.filter((row) => row.event === 'claimed').length;
      const due = [state].filter((s) => s.state === 'due');
      const failed = [state].filter((s) => s.state === 'failed');
      expect(due.map((s) => s.nextSeq)).toEqual(due.map(() => log.length + 1));
      expect(due.map((s) => s.attempt)).toEqual(due.map(() => claims + 1));
      expect(due.map((s) => s.attempt <= POLICY.maxAttempts)).toEqual(
        due.map(() => true),
      );
      expect(failed.map((s) => s.attempts)).toEqual(failed.map(() => claims));
    },
  );

  test.prop([logArb, finalArb, nowArb])(
    'is final once the last row is final, whatever the time',
    (log, final, now) => {
      const withFinal = [...log, ev(log.length + 1, final, 0)];
      expect(foldIntent(withFinal, now).state).toBe(final);
    },
  );
});

describe('the counts for the status route', () => {
  const intent = (sessionId: string): Intent => ({
    sessionId,
    kind: EMAIL_KIND,
    createdAt: T,
  });

  it('counts due, waiting and in flight as pending, and failed, written or not, as failed', () => {
    const intents = ['due', 'wait', 'fly', 'sent', 'skip', 'fail', 'late'].map(
      intent,
    );
    const events = [
      ev(1, 'claimed', T - 10, null, 'wait'),
      ev(2, 'retry', T - 10, null, 'wait'),
      ev(1, 'claimed', T - 10, null, 'fly'),
      ev(1, 'claimed', T - 10, null, 'sent'),
      ev(2, 'sent', T - 10, null, 'sent'),
      ev(1, 'claimed', T - 10, null, 'skip'),
      ev(2, 'skipped', T - 10, 'refunded', 'skip'),
      ev(1, 'claimed', T - 10, null, 'fail'),
      ev(2, 'failed', T - 10, 'http-422', 'fail'),
      ev(1, 'claimed', T - POLICY.retryWindowSeconds - 100, null, 'late'),
      ev(2, 'retry', T - POLICY.retryWindowSeconds - 99, null, 'late'),
    ];
    expect(countsFor(intents, events, T)).toEqual({ pending: 3, failed: 2 });
  });

  it('is zero and zero with nothing stored', () => {
    expect(countsFor([], [], T)).toEqual({ pending: 0, failed: 0 });
  });
});
