import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCatcherSender } from '../../src/email/catcher';
import { POLICY, type EmailMessage } from '../../src/email/ports';
import { blockNetwork } from './support/record';
import {
  MESSAGE,
  STATUS_CLASSES,
  json,
  stubFetch,
  timeoutError,
} from './support/email-http';

const FROM = 'tickets@example.com';

const sender = (
  answer: Parameters<typeof stubFetch>[0],
  options: { replyTo?: string | null; url?: string } = {},
) => {
  const stub = stubFetch(answer);
  const real = createCatcherSender({
    url: new URL(options.url ?? 'http://127.0.0.1:8025'),
    from: FROM,
    replyTo: options.replyTo ?? null,
    fetch: stub.fetch,
  });
  return { ...stub, send: (message: EmailMessage) => real.send(message) };
};

beforeEach(() => {
  blockNetwork();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the Mailpit request', () => {
  it('lists every recipient in one request', async () => {
    const s = sender(json(200, { ID: 'abc' }));
    await s.send({
      ...MESSAGE,
      to: ['steph@example.com', 'deja@example.com'],
    });
    expect(s.calls).toHaveLength(1);
    expect(s.calls[0]?.body).toMatchObject({
      To: [{ Email: 'steph@example.com' }, { Email: 'deja@example.com' }],
    });
  });

  it('posts to /api/v1/send with the Mailpit body', async () => {
    const s = sender(json(200, { ID: 'abc' }));
    await s.send(MESSAGE);
    expect(s.calls).toHaveLength(1);
    const [call] = s.calls;
    expect(call).toMatchObject({
      url: 'http://127.0.0.1:8025/api/v1/send',
      method: 'POST',
      redirect: 'manual',
      headers: { 'content-type': 'application/json' },
      body: {
        From: { Email: FROM },
        To: [{ Email: 'ana@example.com' }],
        Subject: MESSAGE.subject,
        HTML: MESSAGE.html,
        Text: MESSAGE.text,
      },
    });
    expect(Object.keys(call?.body as object).sort()).toEqual([
      'From',
      'HTML',
      'Subject',
      'Text',
      'To',
    ]);
  });

  it('follows the configured port and ignores a trailing slash', async () => {
    const s = sender(json(200, { ID: 'abc' }), {
      url: 'http://localhost:9999/',
    });
    await s.send(MESSAGE);
    expect(s.calls[0]?.url).toBe('http://localhost:9999/api/v1/send');
  });

  it('sends ReplyTo as a list of addresses only when one is configured', async () => {
    const s = sender(json(200, { ID: 'abc' }), {
      replyTo: 'steph@example.com',
    });
    await s.send(MESSAGE);
    expect(s.calls[0]?.body).toMatchObject({
      ReplyTo: [{ Email: 'steph@example.com' }],
    });
  });

  it('uses the send timeout from the policy', async () => {
    const spy = vi.spyOn(AbortSignal, 'timeout');
    await sender(json(200, { ID: 'abc' })).send(MESSAGE);
    expect(spy).toHaveBeenCalledWith(POLICY.sendTimeoutMs);
    spy.mockRestore();
  });
});

describe('the answer, sorted for the outbox', () => {
  it('is ok with Mailpit ID', async () => {
    expect(await sender(json(200, { ID: 'abc' })).send(MESSAGE)).toEqual({
      ok: true,
      providerId: 'abc',
    });
  });

  it.each(STATUS_CLASSES)(
    'sorts status %i, retryable %s',
    async (status, retryable) => {
      const s = sender(
        json(status, { Error: 'invalid From address: ana@example.com' }),
      );
      expect(await s.send(MESSAGE)).toEqual({
        ok: false,
        retryable,
        reason: `http-${String(status)}`,
      });
    },
  );

  it('does not retry a 409', async () => {
    expect(await sender(json(409, {})).send(MESSAGE)).toMatchObject({
      retryable: false,
    });
  });

  it('retries as a timeout and as network, and never throws', async () => {
    expect(await sender(timeoutError()).send(MESSAGE)).toEqual({
      ok: false,
      retryable: true,
      reason: 'timeout',
    });
    expect(
      await sender(new TypeError('fetch failed: ECONNREFUSED')).send(MESSAGE),
    ).toEqual({ ok: false, retryable: true, reason: 'network' });
  });

  it.each([
    ['not JSON', new Response('<html>', { status: 200 })],
    ['an empty body', new Response('', { status: 200 })],
    ['JSON without ID', json(200, { id: 'lower-case is the Resend name' })],
    ['an ID that is not text', json(200, { ID: 5 })],
  ])('retries as bad-answer for a 200 with %s', async (_name, answer) => {
    expect(await sender(answer).send(MESSAGE)).toEqual({
      ok: false,
      retryable: true,
      reason: 'bad-answer',
    });
  });

  it('puts no address or body in any reason', async () => {
    for (const answer of [
      json(400, { Error: 'invalid From address: ana@example.com' }),
      new TypeError('bad ana@example.com'),
    ]) {
      expect(JSON.stringify(await sender(answer).send(MESSAGE))).not.toMatch(
        /ana@|example/,
      );
    }
  });
});
