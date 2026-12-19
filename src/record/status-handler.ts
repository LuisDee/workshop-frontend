import type { RunLog } from './run-log';
import { judge } from './status';

export interface StatusDeps {
  readonly runLog: RunLog;
  /** Unix seconds. */
  readonly now: () => number;
  readonly log: (line: Record<string, unknown>) => void;
}

const HEADERS = {
  'cache-control': 'no-store',
  'content-type': 'application/json',
} as const;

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
      return new Response(JSON.stringify(judge({ latest, now: deps.now() })), {
        status: 200,
        headers: HEADERS,
      });
    } catch {
      deps.log({ event: 'record-status', outcome: 'unreadable' });
      return new Response(JSON.stringify({ state: 'unreadable' }), {
        status: 500,
        headers: HEADERS,
      });
    }
  };
}
