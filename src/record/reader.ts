import { z } from 'astro/zod';
import { SELECT_SQL } from './d1-ledger';

export interface RecordReader {
  selectRows(): Promise<unknown[]>;
}

export type UnreadableReason =
  'no-config' | 'auth' | 'not-found' | 'behind' | 'network' | 'shape';

export class RecordUnreadable extends Error {
  readonly reason: UnreadableReason;
  constructor(reason: UnreadableReason, message: string) {
    super(message);
    this.name = 'RecordUnreadable';
    this.reason = reason;
  }
}

const LITERAL = /'(?:[^']|'')*'/g;
const WRITE_WORDS =
  /\b(insert|update|delete|drop|alter|create|replace|pragma|attach|detach|vacuum|reindex)\b/i;

export function assertSelectOnly(sql: string): void {
  const bare = sql.replace(LITERAL, "''");
  if (bare.includes(';')) {
    throw new Error('the record reader sends one statement and no semicolon');
  }
  if (!/^\s*(select|with)\b/i.test(bare)) {
    throw new Error('the record reader sends only SELECT or WITH');
  }
  if (WRITE_WORDS.test(bare)) {
    throw new Error('the record reader sends no statement that writes');
  }
}

export interface RestReaderConfig {
  readonly accountId: string;
  readonly databaseId: string;
  readonly token: string;
  readonly fetch: typeof fetch;
  readonly sql?: string;
}

const QUERY_TIMEOUT_MS = 30_000;
const NOT_FOUND_CODE = 7404;

const envelope = z.object({
  success: z.boolean(),
  errors: z
    .array(z.object({ code: z.number().optional(), message: z.string() }))
    .default([]),
  result: z
    .array(
      z.object({
        results: z.array(z.unknown()),
        success: z.boolean(),
        meta: z.object({ changed_db: z.literal(false) }),
      }),
    )
    .default([]),
});

function errorsIn(
  body: unknown,
): { code?: number | undefined; message: string }[] {
  const parsed = envelope.pick({ errors: true }).safeParse(body);
  return parsed.success ? parsed.data.errors : [];
}

function unreadable(
  status: number,
  body: unknown,
): RecordUnreadable | undefined {
  const errors = errorsIn(body);
  const said = errors.map((error) => error.message).join(' ');
  if (status === 401 || status === 403) {
    return new RecordUnreadable(
      'auth',
      'Cloudflare refused the API token. It needs the account permission D1 Read.',
    );
  }
  if (status === 404 || errors.some((error) => error.code === NOT_FOUND_CODE)) {
    return new RecordUnreadable(
      'not-found',
      'Cloudflare has no database with that id on that account.',
    );
  }
  if (/no such (column|table)/i.test(said)) {
    return new RecordUnreadable(
      'behind',
      'Run the migrations: record is behind.',
    );
  }
  if (status >= 500 || status === 429) {
    return new RecordUnreadable(
      'network',
      `Cloudflare answered ${String(status)}. Try again in a minute.`,
    );
  }
  return undefined;
}

export function createRestReader(config: RestReaderConfig): RecordReader {
  const sql = config.sql ?? SELECT_SQL;
  return {
    async selectRows(): Promise<unknown[]> {
      assertSelectOnly(sql);
      const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(config.accountId)}/d1/database/${encodeURIComponent(config.databaseId)}/query`;
      let response: Response;
      try {
        response = await config.fetch(url, {
          method: 'POST',
          headers: {
            authorization: `Bearer ${config.token}`,
            'content-type': 'application/json',
          },
          body: JSON.stringify({ sql }),
          signal: AbortSignal.timeout(QUERY_TIMEOUT_MS),
        });
      } catch {
        throw new RecordUnreadable(
          'network',
          'Could not reach Cloudflare. Check the connection and try again.',
        );
      }
      let body: unknown;
      try {
        body = await response.json();
      } catch {
        body = undefined;
      }
      const failure = unreadable(response.status, body);
      if (failure) throw failure;
      const parsed = envelope.safeParse(body);
      const first = parsed.success ? parsed.data.result[0] : undefined;
      if (!response.ok || !parsed.success || !parsed.data.success || !first) {
        throw new RecordUnreadable(
          'shape',
          'Cloudflare answered in a shape this command does not read.',
        );
      }
      return first.results;
    },
  };
}
