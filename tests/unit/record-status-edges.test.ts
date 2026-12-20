import { describe, expect, it } from 'vitest';
import { createStatusHandler } from '../../src/record/status-handler';
import { describeStatus, parseStatus } from '../../src/record/status';
import type { RunLog } from '../../src/record/run-log';

const NOW = 1_800_000_000;

const latestOf = (latest: Awaited<ReturnType<RunLog['latest']>>): RunLog => ({
  latest: () => Promise.resolve(latest),
  append: () => Promise.resolve(),
});

const broken: RunLog = {
  latest: () => Promise.reject(new Error('database is down')),
  append: () => Promise.resolve(),
};

const handlerFor = (runLog: RunLog, lines: Record<string, unknown>[] = []) =>
  createStatusHandler({
    runLog,
    now: () => NOW,
    log: (line) => lines.push(line),
  });

describe('what the public sees from the status route', () => {
  it.each(['POST', 'PUT', 'DELETE'])(
    'refuses %s with 405, names GET as the allowed method and is never cached',
    async (method) => {
      const response = await handlerFor(latestOf(null))(
        new Request('https://example.test/api/record/status', { method }),
      );
      expect(response.status).toBe(405);
      expect(response.headers.get('allow')).toBe('GET');
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(await response.text()).toBe('method not allowed');
    },
  );

  it('answers a GET with 200, JSON, no-store and the judged state', async () => {
    const response = await handlerFor(latestOf(null))(
      new Request('https://example.test/api/record/status'),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/json');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toMatchObject({
      state: 'never_ran',
      serverNow: NOW,
    });
  });

  it('answers 500 with only the word unreadable when the run log cannot be read, and records that it happened', async () => {
    const lines: Record<string, unknown>[] = [];
    const response = await handlerFor(
      broken,
      lines,
    )(new Request('https://example.test/api/record/status'));
    expect(response.status).toBe(500);
    expect(response.headers.get('content-type')).toBe('application/json');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ state: 'unreadable' });
    expect(lines).toEqual([
      {
        event: 'record-status',
        outcome: 'unreadable',
        reason: { name: 'Error', message: 'database is down' },
      },
    ]);
  });

  it('records nothing when the run log is readable', async () => {
    const lines: Record<string, unknown>[] = [];
    await handlerFor(
      latestOf(null),
      lines,
    )(new Request('https://example.test/api/record/status'));
    expect(lines).toEqual([]);
  });
});

describe('reading a status answer back', () => {
  const status = {
    state: 'ok',
    serverNow: NOW,
    lastRunAt: NOW - 60,
    ageSeconds: 60,
    stripePlaces: 3,
    recordPlaces: 3,
    unhealed: 0,
    complete: true,
  };

  it('returns the status for a well-formed answer', () => {
    const withEmails = { ...status, emailsPending: 2, emailsFailed: 1 };
    expect(parseStatus(JSON.stringify(withEmails))).toEqual(withEmails);
  });

  it('reads an answer from before the email counts existed, with both counts null', () => {
    expect(parseStatus(JSON.stringify(status))).toEqual({
      ...status,
      emailsPending: null,
      emailsFailed: null,
    });
  });

  it('refuses an email count that is not a whole number', () => {
    for (const bad of [-1, 1.5, 'two']) {
      expect(
        parseStatus(JSON.stringify({ ...status, emailsPending: bad })),
      ).toBeUndefined();
    }
  });

  it('returns undefined for text that is not JSON, without throwing', () => {
    expect(parseStatus('<html>502 bad gateway</html>')).toBeUndefined();
    expect(parseStatus('')).toBeUndefined();
  });

  it('returns undefined for JSON that is not a status', () => {
    expect(
      parseStatus(JSON.stringify({ state: 'unreadable' })),
    ).toBeUndefined();
    expect(
      parseStatus(JSON.stringify({ ...status, state: 'great' })),
    ).toBeUndefined();
  });
});

describe('the one-line description of a status', () => {
  it('says there is no run yet and shows a question mark for every unknown number', () => {
    expect(
      describeStatus({
        state: 'never_ran',
        serverNow: NOW,
        lastRunAt: null,
        ageSeconds: null,
        stripePlaces: null,
        recordPlaces: null,
        unhealed: null,
        complete: null,
        emailsPending: null,
        emailsFailed: null,
      }),
    ).toBe(
      'no run yet, ? places in Stripe, ? in the record, ? not healed, complete ?',
    );
  });

  it('shows every number and the age of the last run', () => {
    expect(
      describeStatus({
        state: 'drift',
        serverNow: NOW,
        lastRunAt: NOW - 120,
        ageSeconds: 120,
        stripePlaces: 5,
        recordPlaces: 4,
        unhealed: 1,
        complete: false,
        emailsPending: null,
        emailsFailed: null,
      }),
    ).toBe(
      'last run 120 s ago, 5 places in Stripe, 4 in the record, 1 not healed, complete false',
    );
    expect(
      describeStatus({
        state: 'ok',
        serverNow: NOW,
        lastRunAt: NOW - 60,
        ageSeconds: 60,
        stripePlaces: 0,
        recordPlaces: 0,
        unhealed: 0,
        complete: true,
        emailsPending: null,
        emailsFailed: null,
      }),
    ).toBe(
      'last run 60 s ago, 0 places in Stripe, 0 in the record, 0 not healed, complete true',
    );
  });
});

describe('the email counts in the one-line description', () => {
  const base = {
    state: 'ok',
    serverNow: NOW,
    lastRunAt: NOW - 60,
    ageSeconds: 60,
    stripePlaces: 1,
    recordPlaces: 1,
    unhealed: 0,
    complete: true,
  } as const;

  it('adds the counts when email is on', () => {
    expect(describeStatus({ ...base, emailsPending: 2, emailsFailed: 1 })).toBe(
      'last run 60 s ago, 1 places in Stripe, 1 in the record, 0 not healed, complete true, emails 2 pending, 1 failed',
    );
  });

  it('adds nothing when email is off', () => {
    expect(
      describeStatus({ ...base, emailsPending: null, emailsFailed: null }),
    ).not.toContain('emails');
  });
});
