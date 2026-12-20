import { describe, expect, it } from 'vitest';
import {
  judgeStatusAnswer,
  previewUrlFrom,
} from '../../scripts/lib/preview-health.mjs';
import type { Run } from '../../src/record/run-log';
import { judge, parseStatus } from '../../src/record/status';

const NOW = 1_800_000_000;
const run = (over: Partial<Run>): Run => ({
  ranAt: NOW - 60,
  stripePlaces: 3,
  recordPlaces: 3,
  unhealed: 0,
  complete: true,
  inserted: 0,
  stripeCalls: 5,
  ...over,
});

const bodies = {
  never_ran: judge({ latest: null, now: NOW }),
  ok: judge({ latest: run({}), now: NOW }),
  stale: judge({ latest: run({ ranAt: NOW - 100_000 }), now: NOW }),
  drift: judge({ latest: run({ unhealed: 2 }), now: NOW }),
};

describe('judging the status answer of a deployed preview', () => {
  it.each(Object.entries(bodies))(
    'is healthy for a full real answer in state %s',
    (state, status) => {
      expect(status.state).toBe(state);
      const verdict = judgeStatusAnswer(
        { status: 200, body: JSON.stringify(status) },
        parseStatus,
      );
      expect(verdict.healthy).toBe(true);
      expect(verdict.say).toContain(state);
    },
  );

  it('is unhealthy for a body the real parser rejects', () => {
    expect(
      judgeStatusAnswer({ status: 200, body: '{"state":"ok"}' }, parseStatus)
        .healthy,
    ).toBe(false);
  });

  it('is unhealthy on 500 unreadable and says what to check', () => {
    const verdict = judgeStatusAnswer(
      { status: 500, body: '{"state":"unreadable"}' },
      parseStatus,
    );
    expect(verdict.healthy).toBe(false);
    expect(verdict.say).toContain('status 500');
    expect(verdict.say).toContain('D1 binding');
    expect(verdict.say).toContain('migrations');
  });

  it('is unhealthy on 404', () => {
    expect(
      judgeStatusAnswer({ status: 404, body: 'not found' }, parseStatus)
        .healthy,
    ).toBe(false);
  });

  it('is unhealthy on 200 that is not JSON', () => {
    expect(
      judgeStatusAnswer({ status: 200, body: '<html></html>' }, parseStatus)
        .healthy,
    ).toBe(false);
  });

  it('is unhealthy when nothing answered', () => {
    const verdict = judgeStatusAnswer(
      { status: null, body: null },
      parseStatus,
    );
    expect(verdict.healthy).toBe(false);
    expect(verdict.say).toContain('did not answer');
  });

  it('never repeats the response body when unhealthy', () => {
    for (const status of [200, 404, 500]) {
      const verdict = judgeStatusAnswer(
        { status, body: 'ana@example.test secret-page' },
        parseStatus,
      );
      expect(verdict.healthy).toBe(false);
      expect(verdict.say).not.toContain('ana@');
      expect(verdict.say).not.toContain('secret-page');
    }
  });
});

describe('the status address taken from the cf deploy output', () => {
  const want = 'https://task-6-19c-x-app.acct.workers.dev/api/record/status';

  it('reads compact JSON', () => {
    expect(
      previewUrlFrom(
        '{"type":"preview","preview_urls":["https://task-6-19c-x-app.acct.workers.dev"],"deployment_urls":[]}',
      ),
    ).toBe(want);
  });

  it('reads pretty JSON after other output', () => {
    const out = `building...\n{\n  "type": "preview",\n  "preview_urls": [\n    "https://task-6-19c-x-app.acct.workers.dev",\n    "https://other.example"\n  ]\n}\n`;
    expect(previewUrlFrom(out)).toBe(want);
  });

  it('adds https when there is no scheme', () => {
    expect(
      previewUrlFrom('{"preview_urls":["task-6-19c-x-app.acct.workers.dev"]}'),
    ).toBe(want);
  });

  it('keeps only the origin of an address with a path', () => {
    expect(
      previewUrlFrom(
        '{"preview_urls":["https://task-6-19c-x-app.acct.workers.dev/some/path?x=1"]}',
      ),
    ).toBe(want);
  });

  it('is null when cf printed no preview address', () => {
    expect(previewUrlFrom('deployed ok')).toBeNull();
    expect(previewUrlFrom('{"preview_urls":[]}')).toBeNull();
  });
});
