import { describeFailure } from './failure-reason';
import type { RunLog } from './run-log';
import { judge, type EmailCounts } from './status';

export interface StatusDeps {
  readonly runLog: RunLog;
  readonly now: () => number;
  /** Counts of confirmation emails. Resolves null when email is off or unreadable. Never throws a body into the answer. */
  readonly emails?: () => Promise<EmailCounts | null>;
  readonly log: (line: Record<string, unknown>) => void;
}

const HEADERS = {
  'cache-control': 'no-store',
  'content-type': 'application/json',
} as const;

async function emailCounts(deps: StatusDeps): Promise<EmailCounts | null> {
  if (deps.emails === undefined) return null;
  try {
    return await deps.emails();
  } catch (error) {
    deps.log({
      event: 'record-status',
      outcome: 'emails-unreadable',
      reason: describeFailure(error),
    });
    return null;
  }
}

/** Answers 200 with the judged state whenever the run log is readable, else 500. */
export function createStatusHandler(deps: StatusDeps) {
  return async (request: Request): Promise<Response> => {
    if (request.method !== 'GET') {
      return new Response('method not allowed', {
        status: 405,
        headers: { allow: 'GET', 'cache-control': 'no-store' },
      });
    }
    try {
      const latest = await deps.runLog.latest();
      const emails = await emailCounts(deps);
      return new Response(
        JSON.stringify(judge({ latest, now: deps.now(), emails })),
        {
          status: 200,
          headers: HEADERS,
        },
      );
    } catch (error) {
      deps.log({
        event: 'record-status',
        outcome: 'unreadable',
        reason: describeFailure(error),
      });
      return new Response(JSON.stringify({ state: 'unreadable' }), {
        status: 500,
        headers: HEADERS,
      });
    }
  };
}
