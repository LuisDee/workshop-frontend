import { beforeAll, describe, expect, it } from 'vitest';
import { ACCESS_HEADER, decideIndex } from '../../src/admin/door-list-handler';
import { notFound } from '../../src/admin/not-found';
import {
  ALLOWED,
  ENV,
  hs256WithPublicKey,
  keyPair,
  keysOf,
  signed,
  unsecured,
  type KeyPair,
} from './support/access';

let pair: KeyPair;
let other: KeyPair;
let keys: ReturnType<typeof keysOf>;

beforeAll(async () => {
  pair = await keyPair('key-one');
  other = await keyPair('key-one');
  keys = keysOf(pair);
});

async function visit(options: {
  readonly token?: string;
  readonly method?: string;
  readonly env?: Record<string, string | undefined>;
  readonly path?: string;
  readonly keys?: ReturnType<typeof keysOf> | (() => never);
}) {
  const logs: Record<string, unknown>[] = [];
  const decision = await decideIndex({
    request: new Request(`https://example.com${options.path ?? '/admin'}`, {
      method: options.method ?? 'GET',
      headers:
        options.token === undefined ? {} : { [ACCESS_HEADER]: options.token },
    }),
    env: options.env ?? ENV,
    keysFor: () => options.keys ?? keys,
    log: (line) => logs.push(line),
  });
  return { decision, logs };
}

describe('a signed-in organiser who opens /admin is sent to the door list', () => {
  it.each(['/admin', '/admin/'])(
    'answers 302 to /admin/door-list for %s',
    async (path) => {
      const token = await signed(pair, { email: ALLOWED });
      const { decision, logs } = await visit({ token, path });
      expect(decision).toEqual({
        kind: 'redirect',
        location: '/admin/door-list',
        status: 302,
      });
      expect(logs).toEqual([]);
    },
  );

  it('also redirects a HEAD request', async () => {
    const token = await signed(pair, { email: ALLOWED });
    const { decision } = await visit({ token, method: 'HEAD' });
    expect(decision.kind).toBe('redirect');
  });
});

describe('a stranger gets the refusal and no redirect, for every reason the lock has', () => {
  const cases: [string, string, () => Promise<Parameters<typeof visit>[0]>][] =
    [
      ['no header', 'no-header', () => Promise.resolve({})],
      [
        'a token that is not a token',
        'malformed',
        () => Promise.resolve({ token: 'not.a.token' }),
      ],
      [
        'another audience',
        'wrong-audience',
        async () => ({
          token: await signed(pair, { email: ALLOWED, audience: 'other-app' }),
        }),
      ],
      [
        'another issuer',
        'wrong-issuer',
        async () => ({
          token: await signed(pair, {
            email: ALLOWED,
            issuer: 'https://elsewhere.example.cloudflareaccess.com',
          }),
        }),
      ],
      [
        'an expired token',
        'expired',
        async () => ({
          token: await signed(pair, {
            email: ALLOWED,
            expiresIn: Math.floor(Date.now() / 1000) - 600,
          }),
        }),
      ],
      [
        'alg none',
        'bad-algorithm',
        () => Promise.resolve({ token: unsecured(ALLOWED) }),
      ],
      [
        'HS256 with the public key',
        'bad-algorithm',
        async () => ({ token: await hs256WithPublicKey(pair, ALLOWED) }),
      ],
      [
        'another key',
        'bad-signature',
        async () => ({ token: await signed(other, { email: ALLOWED }) }),
      ],
      [
        'an unpublished key',
        'unknown-key',
        async () => ({
          token: await signed(other, { email: ALLOWED, kid: 'not-published' }),
        }),
      ],
      [
        'an address off the list',
        'email-not-allowed',
        async () => ({
          token: await signed(pair, { email: 'someone.else@example.com' }),
        }),
      ],
      [
        'no email in the token',
        'no-email',
        async () => ({ token: await signed(pair, {}) }),
      ],
      [
        'a missing team domain',
        'not-configured',
        async () => ({
          token: await signed(pair, { email: ALLOWED }),
          env: { ...ENV, ACCESS_TEAM_DOMAIN: undefined },
        }),
      ],
      [
        'a missing audience',
        'not-configured',
        async () => ({
          token: await signed(pair, { email: ALLOWED }),
          env: { ...ENV, ACCESS_AUDIENCE: undefined },
        }),
      ],
      [
        'a missing address list',
        'not-configured',
        async () => ({
          token: await signed(pair, { email: ALLOWED }),
          env: { ...ENV, ACCESS_ALLOWED_EMAILS: undefined },
        }),
      ],
      [
        'keys that cannot be fetched',
        'keys-unreachable',
        async () => ({
          token: await signed(pair, { email: ALLOWED }),
          keys: () => {
            throw new TypeError('fetch failed');
          },
        }),
      ],
      ...['POST', 'PUT', 'DELETE', 'PATCH'].map(
        (
          method,
        ): [string, string, () => Promise<Parameters<typeof visit>[0]>] => [
          `${method} with a valid token`,
          'method',
          async () => ({
            token: await signed(pair, { email: ALLOWED }),
            method,
          }),
        ],
      ),
    ];

  it.each(cases)('%s', async (_name, reason, build) => {
    const { decision, logs } = await visit(await build());
    expect(decision).toEqual({ kind: 'refuse', reason });
    expect(decision).not.toHaveProperty('location');
    expect(logs).toEqual([{ event: 'door-list', outcome: 'refused', reason }]);
  });
});

describe('the refusal is the ordinary 404 page', () => {
  it('serves the 404 page body with status 404 and no Location', async () => {
    const asked: string[] = [];
    const response = await notFound(
      {
        fetch: (request) => {
          asked.push(new URL(request.url).pathname);
          return Promise.resolve(new Response('<h1>Not here</h1>'));
        },
      },
      new URL('https://example.com/admin'),
    );
    expect(response.status).toBe(404);
    expect(await response.text()).toBe('<h1>Not here</h1>');
    expect(response.headers.get('location')).toBeNull();
    expect(asked).toEqual(['/404']);
  });

  it('still answers 404 when the 404 page cannot be fetched', async () => {
    const response = await notFound(
      { fetch: () => Promise.reject(new Error('assets down')) },
      new URL('https://example.com/admin'),
    );
    expect(response.status).toBe(404);
  });
});
