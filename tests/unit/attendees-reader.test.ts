import { describe, expect, it, vi } from 'vitest';
import { SELECT_SQL } from '../../src/record/d1-ledger';
import {
  RecordUnreadable,
  assertSelectOnly,
  createRestReader,
} from '../../src/record/reader';

const TOKEN = 'cf-token-that-must-never-print';
const ACCOUNT = 'acct0123';
const DATABASE = 'db-0123';

const ok = (results: unknown[], changed = false) => ({
  success: true,
  errors: [],
  messages: [],
  result: [{ results, success: true, meta: { changed_db: changed } }],
});

type Stub = (
  url: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

function readerWith(stub: Stub, sql?: string) {
  const fetchStub = vi.fn(stub);
  return {
    fetchStub,
    reader: createRestReader({
      accountId: ACCOUNT,
      databaseId: DATABASE,
      token: TOKEN,
      fetch: fetchStub,
      ...(sql === undefined ? {} : { sql }),
    }),
  };
}

const json = (body: unknown, status = 200) =>
  Promise.resolve(Response.json(body, { status }));

async function reasonOf(stub: Stub): Promise<{ reason: string; text: string }> {
  const { reader } = readerWith(stub);
  try {
    await reader.selectRows();
  } catch (error) {
    if (error instanceof RecordUnreadable) {
      return {
        reason: error.reason,
        text: [
          error.message,
          String(error),
          JSON.stringify(error),
          error.stack ?? '',
        ].join('\n'),
      };
    }
    throw error;
  }
  throw new Error('expected the read to fail');
}

describe('the record reader over Cloudflare REST', () => {
  it('sends one POST with exactly the SELECT, the bearer token and nothing else', async () => {
    const { reader, fetchStub } = readerWith(() => json(ok([{ a: 1 }])));
    expect(await reader.selectRows()).toEqual([{ a: 1 }]);
    expect(fetchStub).toHaveBeenCalledTimes(1);
    const [url, init] = fetchStub.mock.calls[0] ?? [];
    expect(url).toBe(
      `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/d1/database/${DATABASE}/query`,
    );
    expect(init?.method).toBe('POST');
    expect(new Headers(init?.headers).get('authorization')).toBe(
      `Bearer ${TOKEN}`,
    );
    const sent = typeof init?.body === 'string' ? init.body : '';
    const body = JSON.parse(sent) as { sql: string };
    expect(Object.keys(body)).toEqual(['sql']);
    expect(body.sql).toBe(SELECT_SQL);
    expect(() => {
      assertSelectOnly(body.sql);
    }).not.toThrow();
    expect(sent).not.toContain(TOKEN);
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('exposes no way to write', () => {
    const { reader } = readerWith(() => json(ok([])));
    expect(Object.keys(reader)).toEqual(['selectRows']);
  });

  it('fails when the envelope says the database changed', async () => {
    const got = await reasonOf(() => json(ok([], true)));
    expect(got.reason).toBe('shape');
  });

  it.each([
    [
      '401',
      () =>
        json(
          {
            success: false,
            errors: [{ code: 10000, message: 'Authentication error' }],
          },
          401,
        ),
      'auth',
    ],
    ['403', () => json({ success: false, errors: [] }, 403), 'auth'],
    ['404', () => json({ success: false, errors: [] }, 404), 'not-found'],
    [
      'error 7404',
      () =>
        json(
          {
            success: false,
            errors: [{ code: 7404, message: 'database not found' }],
          },
          400,
        ),
      'not-found',
    ],
    [
      'no such column',
      () =>
        json(
          {
            success: false,
            errors: [{ code: 7500, message: 'no such column: workshop' }],
          },
          400,
        ),
      'behind',
    ],
    [
      'no such table',
      () =>
        json(
          {
            success: false,
            errors: [{ code: 7500, message: 'no such table: payment_events' }],
          },
          400,
        ),
      'behind',
    ],
    [
      'a thrown fetch',
      () => Promise.reject(new Error(`boom ${TOKEN}`)),
      'network',
    ],
    ['a 502', () => json({}, 502), 'network'],
    [
      'garbage text',
      () => Promise.resolve(new Response('<html>nope</html>')),
      'shape',
    ],
    [
      'an envelope without a result',
      () => json({ success: true, errors: [], result: [] }),
      'shape',
    ],
    [
      'rows that are not a list',
      () =>
        json({
          success: true,
          errors: [],
          result: [
            { results: 'x', success: true, meta: { changed_db: false } },
          ],
        }),
      'shape',
    ],
  ])('maps %s to %s', async (_name, stub, reason) => {
    const got = await reasonOf(stub);
    expect(got.reason).toBe(reason);
    expect(got.text).not.toContain(TOKEN);
  });

  it.each([
    'SELECT 1; DROP TABLE payment_events',
    'SELECT 1;',
    'DROP TABLE payment_events',
    'INSERT INTO payment_events (event_id) VALUES (1)',
    'UPDATE payment_events SET amount = 0',
    'DELETE FROM payment_events',
    'WITH x AS (SELECT 1) DELETE FROM payment_events',
    'PRAGMA writable_schema = 1',
    '',
  ])('refuses %j before any network call', async (sql) => {
    expect(() => {
      assertSelectOnly(sql);
    }).toThrow();
    const { reader, fetchStub } = readerWith(() => json(ok([])), sql);
    await expect(reader.selectRows()).rejects.toThrow();
    expect(fetchStub).not.toHaveBeenCalled();
  });

  it.each([
    SELECT_SQL,
    "SELECT ';' AS semicolon",
    "SELECT 'it''s; fine' AS text",
    'WITH a AS (SELECT 1 AS n) SELECT n FROM a',
    '  select 1',
  ])('accepts %j', (sql) => {
    expect(() => {
      assertSelectOnly(sql);
    }).not.toThrow();
  });
});
