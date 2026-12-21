import { describe, expect, it } from 'vitest';
import {
  judgeStatusRoute,
  readStartReport,
} from '../../scripts/lib/dev-server.mjs';
import { judge, parseStatus } from '../../src/record/status';

const NOW = 1_800_000_000;
const JSON_HEADERS = {
  contentType: 'application/json',
  cacheControl: 'no-store',
};

const RUNNING =
  '{"message":"Dev server running at http://127.0.0.1:4478 (pid 45116)\\n  Stop:   astro dev stop\\n  Status: astro dev status\\n  Logs:   astro dev logs","label":"SKIP_FORMAT","level":"info"}\n';

describe('what the dev server check accepts from the status route', () => {
  it.each(['never_ran', 'ok'] as const)(
    'accepts the handler answering 200 with a full status, state %s',
    (state) => {
      const body = JSON.stringify(
        judge({
          latest:
            state === 'ok'
              ? {
                  ranAt: NOW - 60,
                  stripePlaces: 1,
                  recordPlaces: 1,
                  unhealed: 0,
                  complete: true,
                  inserted: 0,
                  stripeCalls: 2,
                }
              : null,
          now: NOW,
        }),
      );
      const verdict = judgeStatusRoute(
        { status: 200, body, ...JSON_HEADERS },
        parseStatus,
      );
      expect(verdict.healthy).toBe(true);
    },
  );

  it('accepts the handler answering that it cannot read its database, which is all a dev server without migrations can say', () => {
    const verdict = judgeStatusRoute(
      { status: 500, body: '{"state":"unreadable"}', ...JSON_HEADERS },
      parseStatus,
    );
    expect(verdict.healthy).toBe(true);
  });

  it.each([
    [
      'an HTML error page with status 500',
      {
        status: 500,
        body: '<!doctype html><title>Error</title>',
        contentType: 'text/html',
        cacheControl: null,
      },
    ],
    [
      'the word unreadable in an HTML page',
      {
        status: 500,
        body: '{"state":"unreadable"}',
        contentType: 'text/html',
        cacheControl: null,
      },
    ],
    [
      'another process that answers 200 with a state and nothing else',
      { status: 200, body: '{"state":"ok"}', ...JSON_HEADERS },
    ],
    [
      'an unreadable answer from something that does not send no-store',
      {
        status: 500,
        body: '{"state":"unreadable"}',
        contentType: 'application/json',
        cacheControl: null,
      },
    ],
    [
      'an unreadable answer with extra fields',
      {
        status: 500,
        body: '{"state":"unreadable","stack":"at x"}',
        ...JSON_HEADERS,
      },
    ],
    ['a 404', { status: 404, body: 'not found', ...JSON_HEADERS }],
    [
      'no answer',
      { status: null, body: null, contentType: null, cacheControl: null },
    ],
  ])('refuses %s', (_name, answer) => {
    expect(judgeStatusRoute(answer, parseStatus).healthy).toBe(false);
  });

  it('says what it proves in the words of the gate', () => {
    const verdict = judgeStatusRoute(
      { status: 500, body: '{"state":"unreadable"}', ...JSON_HEADERS },
      parseStatus,
    );
    expect(verdict.say).toMatch(/Worker loaded and answered its own route/);
  });
});

describe('what the dev server check reads from astro dev --background', () => {
  it('reads the address and pid of a server it just started', () => {
    expect(readStartReport(RUNNING)).toEqual({
      existing: false,
      url: 'http://127.0.0.1:4478',
      pid: 45116,
    });
  });

  it('tells a server that was already running from one it started', () => {
    expect(
      readStartReport(
        RUNNING.replace('Dev server running', 'Dev server already running'),
      ),
    ).toMatchObject({ existing: true, pid: 45116 });
  });

  it.each([
    '',
    'not json',
    '{"message":"something else"}\n',
    RUNNING.replace('45116', '1'),
    RUNNING.replace('45116', '0'),
  ])('reads nothing from %j', (output) => {
    expect(readStartReport(output)).toBeUndefined();
  });
});
