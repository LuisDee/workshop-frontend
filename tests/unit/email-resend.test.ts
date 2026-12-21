import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POLICY, type EmailMessage } from '../../src/email/ports';
import { createResendSender } from '../../src/email/resend';
import { fakeKey } from './fake-keys';
import { blockNetwork } from './support/record';
import {
  MESSAGE,
  STATUS_CLASSES,
  json,
  stubFetch,
  timeoutError,
} from './support/email-http';

const KEY = fakeKey('re_', 'UnitTestOnly_key-0123456789');
const FROM = 'tickets@example.com';

const sender = (
  answer: Parameters<typeof stubFetch>[0],
  replyTo: string | null = null,
) => {
  const stub = stubFetch(answer);
  const real = createResendSender({
    apiKey: KEY,
    from: FROM,
    replyTo,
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

describe('the Resend request', () => {
  it('sends one request that lists every recipient', async () => {
    const s = sender(json(200, { id: 'msg_1' }));
    await s.send({
      ...MESSAGE,
      to: ['steph@example.com', 'deja@example.com'],
    });
    expect(s.calls).toHaveLength(1);
    expect(s.calls[0]?.body).toMatchObject({
      to: ['steph@example.com', 'deja@example.com'],
    });
  });

  it('posts the documented shape with the idempotency key', async () => {
    const s = sender(json(200, { id: 'msg_1' }));
    await s.send(MESSAGE);
    expect(s.calls).toHaveLength(1);
    const [call] = s.calls;
    expect(call).toMatchObject({
      url: 'https://api.resend.com/emails',
      method: 'POST',
      redirect: 'manual',
      headers: {
        authorization: `Bearer ${KEY}`,
        'content-type': 'application/json',
        'user-agent': 'workshop-frontend',
        'idempotency-key': MESSAGE.idempotencyKey,
      },
      body: {
        from: FROM,
        to: MESSAGE.to,
        subject: MESSAGE.subject,
        html: MESSAGE.html,
        text: MESSAGE.text,
      },
    });
    expect(Object.keys(call?.body as object).sort()).toEqual([
      'from',
      'html',
      'subject',
      'text',
      'to',
    ]);
  });

  it('sends reply_to only when one is configured', async () => {
    const s = sender(json(200, { id: 'msg_1' }), 'steph@example.com');
    await s.send(MESSAGE);
    expect(s.calls[0]?.body).toMatchObject({ reply_to: ['steph@example.com'] });
  });

  it('sends the same key for every attempt at one email and another for another email', async () => {
    const s = sender(json(200, { id: 'msg_1' }));
    await s.send(MESSAGE);
    await s.send(MESSAGE);
    await s.send({ ...MESSAGE, idempotencyKey: 'confirmation-cs_test_000002' });
    const keys = s.calls.map((c) => c.headers['idempotency-key']);
    expect(keys).toEqual([
      'confirmation-cs_test_000001',
      'confirmation-cs_test_000001',
      'confirmation-cs_test_000002',
    ]);
  });

  it('gives the call the send timeout from the policy', async () => {
    const spy = vi.spyOn(AbortSignal, 'timeout');
    const s = sender(json(200, { id: 'msg_1' }));
    await s.send(MESSAGE);
    expect(spy).toHaveBeenCalledWith(POLICY.sendTimeoutMs);
    expect(s.calls[0]?.signal).toBeInstanceOf(AbortSignal);
    spy.mockRestore();
  });
});

describe('the answer, sorted for the outbox', () => {
  it('is ok with the provider id for a 200 with an id', async () => {
    const s = sender(json(200, { id: 'msg_42' }));
    expect(await s.send(MESSAGE)).toEqual({ ok: true, providerId: 'msg_42' });
  });

  it.each(STATUS_CLASSES)(
    'sorts status %i, retryable %s',
    async (status, retryable) => {
      const s = sender(
        json(status, { name: 'x', message: 'secret ana@example.com' }),
      );
      expect(await s.send(MESSAGE)).toEqual({
        ok: false,
        retryable,
        reason: `http-${String(status)}`,
      });
    },
  );

  it('treats any other 2xx as accepted only when it carries an id, else retries as bad-answer', async () => {
    expect(await sender(json(201, { id: 'msg_9' })).send(MESSAGE)).toEqual({
      ok: true,
      providerId: 'msg_9',
    });
    expect(
      await sender(new Response(null, { status: 204 })).send(MESSAGE),
    ).toEqual({ ok: false, retryable: true, reason: 'bad-answer' });
  });

  it('retries a 409 that says another request with the key is in flight', async () => {
    const s = sender(
      json(409, {
        statusCode: 409,
        name: 'concurrent_idempotent_requests',
        message: 'x',
      }),
    );
    expect(await s.send(MESSAGE)).toEqual({
      ok: false,
      retryable: true,
      reason: 'http-409-concurrent',
    });
  });

  it('does not retry a 409 for the same key with another body', async () => {
    const s = sender(
      json(409, {
        statusCode: 409,
        name: 'invalid_idempotent_request',
        message: 'x',
      }),
    );
    expect(await s.send(MESSAGE)).toEqual({
      ok: false,
      retryable: false,
      reason: 'http-409',
    });
    const bare = sender(new Response('conflict', { status: 409 }));
    expect(await bare.send(MESSAGE)).toMatchObject({ retryable: false });
  });

  it('retries as a timeout when the call times out, and never throws', async () => {
    const s = sender(timeoutError());
    expect(await s.send(MESSAGE)).toEqual({
      ok: false,
      retryable: true,
      reason: 'timeout',
    });
  });

  it('retries as a timeout when the abort fires while the body is read', async () => {
    const s = sender(() =>
      Promise.reject(
        Object.assign(new Error('aborted'), { name: 'AbortError' }),
      ),
    );
    expect(await s.send(MESSAGE)).toMatchObject({
      retryable: true,
      reason: 'timeout',
    });
  });

  it('retries as network when the fetch fails', async () => {
    const s = sender(new TypeError('fetch failed: ECONNRESET ana@example.com'));
    expect(await s.send(MESSAGE)).toEqual({
      ok: false,
      retryable: true,
      reason: 'network',
    });
  });

  it.each([
    ['not JSON', new Response('<html>gateway</html>', { status: 200 })],
    ['an empty body', new Response('', { status: 200 })],
    ['JSON without an id', json(200, { ok: true })],
    ['an id that is not text', json(200, { id: 7 })],
    ['an empty id', json(200, { id: '' })],
    ['null', json(200, null)],
  ])('retries as bad-answer for a 200 with %s', async (_name, answer) => {
    const s = sender(answer);
    expect(await s.send(MESSAGE)).toEqual({
      ok: false,
      retryable: true,
      reason: 'bad-answer',
    });
  });

  it('puts no address, key or body in any reason', async () => {
    const answers = [
      json(500, { message: `key ${KEY} to ana@example.com` }),
      json(400, { message: `key ${KEY} to ana@example.com` }),
      new TypeError(`bad ${KEY} ana@example.com`),
      timeoutError(),
      json(200, { nope: KEY }),
    ];
    for (const answer of answers) {
      const result = await sender(answer).send(MESSAGE);
      expect(JSON.stringify(result)).not.toMatch(/ana@|re_|example/);
    }
  });
});
