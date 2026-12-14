import { describe, expect, it } from 'vitest';
import { createClientErrorHandler } from '../../src/errors/handler';

function setup() {
  const lines: Record<string, unknown>[] = [];
  const handle = createClientErrorHandler({ log: (line) => lines.push(line) });
  return { handle, lines };
}

const post = (body: string, extra: Record<string, string> = {}) =>
  new Request('https://workshop.test/api/client-error', {
    method: 'POST',
    body,
    headers: {
      'user-agent': 'Secret Browser 1.0',
      'x-forwarded-for': '203.0.113.9',
      'cf-connecting-ip': '203.0.113.9',
      cookie: 'a=b',
      ...extra,
    },
  });

const report = { kind: 'availability', message: 'status 500', path: '/' };

describe('POST /api/client-error', () => {
  it('logs one allowlisted line and answers 204 with no body', async () => {
    const { handle, lines } = setup();
    const response = await handle(post(JSON.stringify(report)));
    expect(response.status).toBe(204);
    expect(await response.text()).toBe('');
    expect(lines).toEqual([{ event: 'client-error', ...report }]);
  });

  it('drops extra fields and the query string before logging', async () => {
    const { handle, lines } = setup();
    await handle(
      post(
        JSON.stringify({
          ...report,
          message: 'failed https://x.test/p?email=a@b.c',
          email: 'a@b.c',
        }),
      ),
    );
    expect(lines).toEqual([
      {
        event: 'client-error',
        kind: 'availability',
        message: 'failed https://x.test/p',
        path: '/',
      },
    ]);
  });

  it('logs nothing about the visitor or the request headers', async () => {
    const { handle, lines } = setup();
    await handle(post(JSON.stringify(report)));
    const text = JSON.stringify(lines);
    for (const secret of ['203.0.113.9', 'Secret Browser', 'a=b', 'cookie']) {
      expect(text).not.toContain(secret);
    }
  });

  it.each(['GET', 'PUT', 'DELETE', 'HEAD'])('refuses %s', async (method) => {
    const { handle, lines } = setup();
    const response = await handle(
      new Request('https://workshop.test/api/client-error', { method }),
    );
    expect(response.status).toBe(405);
    expect(response.headers.get('allow')).toBe('POST');
    expect(lines).toEqual([]);
  });

  it.each([
    ['text that is not JSON', 'nope'],
    ['an unknown kind', JSON.stringify({ ...report, kind: 'other' })],
    ['an empty body', ''],
  ])('answers 400 for %s and logs nothing', async (_name, body) => {
    const { handle, lines } = setup();
    const response = await handle(post(body));
    expect(response.status).toBe(400);
    expect(lines).toEqual([]);
  });

  it('refuses a body over 2048 bytes with 413, whatever the length header says', async () => {
    const { handle, lines } = setup();
    const big = JSON.stringify({ ...report, padding: 'x'.repeat(2100) });
    expect((await handle(post(big))).status).toBe(413);
    const lying = post(big, { 'content-length': '10' });
    expect((await handle(lying)).status).toBe(413);
    expect(lines).toEqual([]);
  });

  it('accepts a body of exactly 2048 bytes', async () => {
    const { handle, lines } = setup();
    const head = JSON.stringify({ ...report, padding: '' });
    const body = JSON.stringify({
      ...report,
      padding: 'x'.repeat(2048 - head.length),
    });
    expect(new TextEncoder().encode(body).length).toBe(2048);
    expect((await handle(post(body))).status).toBe(204);
    expect(lines).toHaveLength(1);
  });

  it('never echoes the body back', async () => {
    const { handle } = setup();
    const response = await handle(
      post('{"kind":"nope","message":"secret-me"}'),
    );
    expect(await response.text()).not.toContain('secret-me');
  });
});
