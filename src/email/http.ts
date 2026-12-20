import { POLICY, type SendResult } from './ports';

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export const defaultFetch: FetchLike = (input, init) =>
  globalThis.fetch(input, init);

const CONCURRENT_IDEMPOTENT = 'concurrent_idempotent_requests';

const failure = (retryable: boolean, reason: string): SendResult => ({
  ok: false,
  retryable,
  reason,
});

const isTimeout = (error: unknown): boolean =>
  error instanceof Error &&
  (error.name === 'TimeoutError' || error.name === 'AbortError');

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

const field = (value: unknown, name: string): unknown =>
  typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)[name]
    : undefined;

/**
 * One provider call, sorted into the three answers the outbox understands.
 * `idField` names the key that holds the provider's message id on success.
 * The reason is a short code. It never carries the body, an address or a key.
 */
export async function postJson(
  fetchLike: FetchLike,
  url: string,
  headers: Record<string, string>,
  body: unknown,
  idField: string,
): Promise<SendResult> {
  let response: Response;
  let answer: unknown;
  try {
    response = await fetchLike(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      redirect: 'manual',
      signal: AbortSignal.timeout(POLICY.sendTimeoutMs),
    });
    answer = await readJson(response);
  } catch (error) {
    return failure(true, isTimeout(error) ? 'timeout' : 'network');
  }
  const { status } = response;
  if (status >= 200 && status < 300) {
    const id = field(answer, idField);
    return typeof id === 'string' && id !== ''
      ? { ok: true, providerId: id }
      : failure(true, 'bad-answer');
  }
  if (status === 409) {
    return field(answer, 'name') === CONCURRENT_IDEMPOTENT
      ? failure(true, 'http-409-concurrent')
      : failure(false, 'http-409');
  }
  return failure(status === 429 || status >= 500, `http-${String(status)}`);
}
