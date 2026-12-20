import type { FetchLike } from '../../../src/email/http';
import type { EmailMessage } from '../../../src/email/ports';

export interface Call {
  readonly url: string;
  readonly method: string | undefined;
  readonly headers: Record<string, string>;
  readonly body: unknown;
  readonly signal: AbortSignal | null | undefined;
  readonly redirect: RequestRedirect | undefined;
}

export type Answer = Response | Error | (() => Promise<Response>);

/** A fetch that records what it was given and answers as told. No network. */
export function stubFetch(answer: Answer): {
  fetch: FetchLike;
  calls: Call[];
} {
  const calls: Call[] = [];
  const fetch: FetchLike = (url, init) => {
    calls.push({
      url,
      method: init.method,
      headers: Object.fromEntries(
        Object.entries((init.headers ?? {}) as Record<string, string>),
      ),
      body: typeof init.body === 'string' ? JSON.parse(init.body) : init.body,
      signal: init.signal,
      redirect: init.redirect,
    });
    if (answer instanceof Error) return Promise.reject(answer);
    if (typeof answer === 'function') return answer();
    return Promise.resolve(answer.clone());
  };
  return { fetch, calls };
}

export const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

export const MESSAGE: EmailMessage = {
  to: 'ana@example.com',
  subject: 'You are in: Beginner Heels',
  html: '<p>See you there</p>',
  text: 'See you there',
  idempotencyKey: 'confirmation-cs_test_000001',
};

/** The status codes both adapters must sort the same way. */
export const STATUS_CLASSES: readonly [number, boolean][] = [
  [400, false],
  [401, false],
  [403, false],
  [404, false],
  [408, false],
  [413, false],
  [422, false],
  [429, true],
  [500, true],
  [502, true],
  [503, true],
  [504, true],
  [301, false],
];

export const timeoutError = (): Error =>
  Object.assign(new Error('The operation timed out'), {
    name: 'TimeoutError',
  });
