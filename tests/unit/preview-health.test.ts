import { describe, expect, it } from 'vitest';
import {
  judgeStatusAnswer,
  statusUrlFor,
} from '../../scripts/lib/preview-health.mjs';

const answer = (status: number | null, body: unknown) => ({
  status,
  body: body === null ? null : JSON.stringify(body),
});

describe('judging the status answer of a deployed preview', () => {
  it.each(['never_ran', 'ok', 'stale', 'drift'])(
    'is healthy when the record says %s',
    (state) => {
      expect(judgeStatusAnswer(answer(200, { state })).healthy).toBe(true);
    },
  );

  it('is unhealthy on 500 unreadable and says what to check', () => {
    const verdict = judgeStatusAnswer(answer(500, { state: 'unreadable' }));
    expect(verdict.healthy).toBe(false);
    expect(verdict.say).toContain('cannot read its payment database');
    expect(verdict.say).toContain('D1 binding');
    expect(verdict.say).toContain('migrations');
  });

  it('is unhealthy when unreadable comes with a 200', () => {
    expect(
      judgeStatusAnswer(answer(200, { state: 'unreadable' })).healthy,
    ).toBe(false);
  });

  it('is unhealthy on 404', () => {
    expect(judgeStatusAnswer({ status: 404, body: 'not found' }).healthy).toBe(
      false,
    );
  });

  it('is unhealthy on 200 with a state it does not know', () => {
    expect(judgeStatusAnswer(answer(200, { state: 'fine' })).healthy).toBe(
      false,
    );
  });

  it('is unhealthy when nothing answered', () => {
    const verdict = judgeStatusAnswer({ status: null, body: null });
    expect(verdict.healthy).toBe(false);
    expect(verdict.say).toContain('did not answer');
  });

  it('is unhealthy on a body that is not JSON, and never echoes it', () => {
    const verdict = judgeStatusAnswer({
      status: 200,
      body: '<html>secret-page</html>',
    });
    expect(verdict.healthy).toBe(false);
    expect(verdict.say).not.toContain('secret-page');
  });

  it('never echoes a body beyond the state word', () => {
    const verdict = judgeStatusAnswer(
      answer(500, { state: 'ana@example.test is down' }),
    );
    expect(verdict.say).not.toContain('ana@');
  });
});

describe('the status address of a preview', () => {
  const sandbox = 'https://sandbox-workshop-frontend.acct.workers.dev';

  it('is the sandbox address for the default name', () => {
    expect(statusUrlFor(sandbox, 'sandbox')).toBe(
      'https://sandbox-workshop-frontend.acct.workers.dev/api/record/status',
    );
  });

  it('swaps the first label for another preview name', () => {
    expect(statusUrlFor(sandbox, 'feature')).toBe(
      'https://feature-workshop-frontend.acct.workers.dev/api/record/status',
    );
  });
});
