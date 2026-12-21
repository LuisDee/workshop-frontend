import { beforeAll, describe, expect, it } from 'vitest';
import {
  ADMIN_HEADERS,
  isAdminPath,
  withAdminHeaders,
} from '../../src/admin/headers';
import { ACCESS_HEADER } from '../../src/admin/door-list-handler';
import { withSecurityHeaders } from '../../src/headers';
import {
  ALLOWED,
  keyPair,
  keysOf,
  runDoor,
  signed,
  type KeyPair,
} from './support/access';

const EXPECTED = {
  'cache-control': 'no-store',
  'x-robots-tag': 'noindex',
  'referrer-policy': 'no-referrer',
};

const seen = (response: Response) =>
  Object.fromEntries(
    Object.keys(EXPECTED).map((name) => [name, response.headers.get(name)]),
  );

let pair: KeyPair;
beforeAll(async () => {
  pair = await keyPair('k');
});

describe('every answer under /admin carries the three headers', () => {
  const answers: [string, () => Promise<Response>][] = [
    ['the list', () => answerFor('list')],
    ['the 404', () => answerFor('refuse')],
    ['the 503', () => answerFor('unreadable')],
  ];

  async function answerFor(kind: string): Promise<Response> {
    const token = await signed(pair, { email: ALLOWED });
    const { decision } = await runDoor({
      keys: keysOf(pair),
      headers: kind === 'refuse' ? {} : { [ACCESS_HEADER]: token },
      readFails: kind === 'unreadable',
    });
    expect(decision.kind).toBe(kind);
    const status = { list: 200, refuse: 404, unreadable: 503 }[kind] ?? 500;
    return withSecurityHeaders(withAdminHeaders(new Response('x', { status })));
  }

  it.each(answers)('on %s', async (_name, answer) => {
    expect(seen(await answer())).toEqual(EXPECTED);
  });

  it('keeps Referrer-Policy no-referrer when the site headers are added after', () => {
    const response = withSecurityHeaders(withAdminHeaders(new Response('x')));
    expect(response.headers.get('referrer-policy')).toBe('no-referrer');
  });

  it('sets them on a response whose headers are frozen', () => {
    const frozen = Response.redirect('https://example.com/', 302);
    expect(seen(withAdminHeaders(frozen))).toEqual(EXPECTED);
  });

  it('overrides a cache header set earlier', () => {
    const response = withAdminHeaders(
      new Response('x', { headers: { 'cache-control': 'public, max-age=60' } }),
    );
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('names exactly the three headers', () => {
    expect(
      Object.keys(ADMIN_HEADERS)
        .map((n) => n.toLowerCase())
        .sort(),
    ).toEqual(Object.keys(EXPECTED).sort());
  });
});

describe('which paths count as admin', () => {
  it.each(['/admin', '/admin/', '/admin/door-list', '/admin/door-list/x'])(
    '%s is admin',
    (path) => {
      expect(isAdminPath(path)).toBe(true);
    },
  );
  it.each(['/', '/administrator', '/api/admin', '/adminx/y'])(
    '%s is not',
    (path) => {
      expect(isAdminPath(path)).toBe(false);
    },
  );
});
