import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { assertSelectOnly } from '../../src/record/reader';

const root = path.join(import.meta.dirname, '../..');
const SOURCE = /\.(ts|mts|astro|mjs|js|sql)$/;

function sourceFiles(dir: string): string[] {
  return readdirSync(path.join(root, dir), {
    recursive: true,
    withFileTypes: true,
  })
    .filter((entry) => entry.isFile() && SOURCE.test(entry.name))
    .map((entry) =>
      path.relative(root, path.join(entry.parentPath, entry.name)),
    );
}

const read = (file: string) => readFileSync(path.join(root, file), 'utf8');

const CHANGES_ROWS = [
  /\bUPDATE\s+[\w"`[\]]+\s+SET\b/i,
  /\bDELETE\s+FROM\b/i,
  /\bREPLACE\s+INTO\b/i,
  /\bOR\s+REPLACE\b/i,
  /\bDO\s+UPDATE\b/i,
  /\bTRUNCATE\b/i,
  /\bDROP\s+(TABLE|TRIGGER)\b/i,
];

describe('nothing in src changes or removes a stored payment', () => {
  const files = sourceFiles('src');

  it('looks at the files it is meant to look at', () => {
    expect(files).toContain('src/record/d1-ledger.ts');
    expect(files).toContain('src/pages/api/stripe/webhook.ts');
    expect(files).toContain('src/email/store.ts');
    expect(files).toContain('src/email/drain.ts');
  });

  it('has no UPDATE, DELETE, REPLACE or DROP statement in any source file', () => {
    const offenders = files.flatMap((file) =>
      CHANGES_ROWS.filter((pattern) => pattern.test(read(file))).map(
        (pattern) => `${file}: ${String(pattern)}`,
      ),
    );
    expect(offenders).toEqual([]);
  });

  it('would catch each statement it forbids', () => {
    for (const sql of [
      'UPDATE payment_events SET amount = 1',
      'DELETE FROM payment_events',
      'REPLACE INTO payment_events VALUES (1)',
      'INSERT OR REPLACE INTO payment_events VALUES (1)',
      'INSERT INTO t VALUES (1) ON CONFLICT DO UPDATE SET a = 1',
      'DROP TABLE payment_events',
    ]) {
      expect(CHANGES_ROWS.some((pattern) => pattern.test(sql))).toBe(true);
    }
  });
});

describe('only the webhook and the scheduled reconciliation write the payment record', () => {
  const files = sourceFiles('src');
  const importing = (needle: RegExp) =>
    files.filter((file) => needle.test(read(file))).sort();

  it('builds the database ledger in the webhook route, the scheduled reconciliation and the email runtime, which only reads it, and nowhere else', () => {
    expect(importing(/createD1Ledger/)).toEqual([
      'src/email/runtime.ts',
      'src/pages/api/stripe/webhook.ts',
      'src/record/d1-ledger.ts',
      'src/record/scheduled.ts',
    ]);
  });

  it('builds the run log in the status route and the scheduled reconciliation, and nowhere else', () => {
    expect(importing(/createD1RunLog/)).toEqual([
      'src/pages/api/record/status.ts',
      'src/record/d1-run-log.ts',
      'src/record/scheduled.ts',
    ]);
  });

  it('reads the D1 binding in the webhook route, the status route and the door list page, and nowhere else', () => {
    expect(importing(/cloudflare:workers/)).toEqual([
      'src/cloudflare-workers.d.ts',
      'src/pages/admin/door-list.astro',
      'src/pages/admin/index.astro',
      'src/pages/api/record/status.ts',
      'src/pages/api/stripe/webhook.ts',
    ]);
  });

  it('keeps the admin index to the lock: it never touches the D1 binding', () => {
    const source = readFileSync('src/pages/admin/index.astro', 'utf8');
    expect(source).not.toMatch(/\bDB\b|selectLedgerRows/);
  });

  it('reads the record for the door list through one function that sends only SELECT', async () => {
    expect(importing(/\bselectLedgerRows\b/)).toEqual([
      'src/pages/admin/door-list.astro',
      'src/record/d1-ledger.ts',
    ]);
    const statements: string[] = [];
    const { selectLedgerRows } = await import('../../src/record/d1-ledger');
    await selectLedgerRows({
      prepare: (sql) => {
        statements.push(sql);
        return {
          bind: () => {
            throw new Error('the door list binds nothing and writes nothing');
          },
          all: () => Promise.resolve({ results: [] }),
        };
      },
    });
    expect(statements).toHaveLength(1);
    expect(() => {
      assertSelectOnly(statements[0] ?? '');
    }).not.toThrow();
  });

  it('appends to the ledger only inside the one ingest function', () => {
    expect(importing(/ledger\.append\(/i)).toEqual(['src/record/ingest.ts']);
  });

  it('appends anything at all only in the ingest function and the run log writers', () => {
    expect(importing(/\.append\(/)).toEqual([
      'src/email/drain.ts',
      'src/record/ingest.ts',
      'src/record/reconcile.ts',
      'src/record/scheduled.ts',
    ]);
  });
});

describe('the run log is insert-only too', () => {
  it('has the triggers that refuse an update and a delete', () => {
    const sql = read('migrations/0003_reconcile_runs.sql');
    expect(sql).toContain('BEFORE UPDATE ON reconcile_runs');
    expect(sql).toContain('BEFORE DELETE ON reconcile_runs');
    expect(sql.match(/RAISE\(ABORT, 'append-only'\)/g)).toHaveLength(2);
  });
});

describe('the migration is the only place the record is shaped', () => {
  it('has the append-only triggers the writer relies on', () => {
    const sql = read('migrations/0001_payment_events.sql');
    for (const trigger of [
      'BEFORE UPDATE ON payment_events',
      'BEFORE DELETE ON payment_events',
      'BEFORE INSERT ON payment_events',
    ]) {
      expect(sql).toContain(trigger);
    }
    expect(sql.match(/RAISE\(ABORT, 'append-only'\)/g)).toHaveLength(3);
  });
});

describe('the email outbox is insert-only too', () => {
  const sql = read('migrations/0004_email_outbox.sql');

  it('has the triggers that refuse an update, a delete and a replace on both tables', () => {
    for (const table of ['email_outbox', 'email_log']) {
      for (const trigger of [
        `BEFORE UPDATE ON ${table}`,
        `BEFORE DELETE ON ${table}`,
        `BEFORE INSERT ON ${table}`,
      ]) {
        expect(sql).toContain(trigger);
      }
    }
    expect(sql.match(/RAISE\(ABORT, 'append-only'\)/g)).toHaveLength(6);
  });

  it('gives payment_events no column for the email', () => {
    expect(sql).not.toMatch(/ALTER\s+TABLE\s+payment_events/i);
  });

  it('keeps the unique keys that make one email per session and kind', () => {
    expect(sql).toContain('UNIQUE (session_id, kind)');
    expect(sql).toContain('UNIQUE (session_id, kind, seq)');
  });

  it('writes the outbox only in the migration trigger and the log only in the email store', () => {
    const files = sourceFiles('src');
    const naming = (needle: RegExp) =>
      files.filter((file) => needle.test(read(file))).sort();
    expect(naming(/INSERT\s+INTO\s+email_outbox/i)).toEqual([]);
    expect(naming(/INSERT\s+INTO\s+email_log/i)).toEqual([
      'src/email/store.ts',
    ]);
    expect(
      naming(/\b(FROM|INTO|UPDATE|TABLE)\s+email_(outbox|log)\b/i),
    ).toEqual(['src/email/store.ts']);
  });

  it('never builds the database email store inside the drain, the renderer or the fold', () => {
    for (const file of ['drain', 'render', 'state']) {
      expect(read(`src/email/${file}.ts`)).not.toMatch(/createD1EmailStore/);
    }
  });
});

describe('the organiser notice migration keeps both email tables insert-only', () => {
  const sql = read('migrations/0005_email_organiser_notice.sql');

  it('recreates the triggers that refuse an update, a delete and a replace on both tables', () => {
    for (const table of ['email_outbox', 'email_log']) {
      for (const trigger of [
        `BEFORE UPDATE ON ${table}`,
        `BEFORE DELETE ON ${table}`,
        `BEFORE INSERT ON ${table}`,
      ]) {
        expect(sql).toContain(trigger);
      }
    }
    expect(sql.match(/RAISE\(ABORT, 'append-only'\)/g)).toHaveLength(6);
  });

  it('keeps the unique keys and allows exactly the two kinds', () => {
    expect(sql).toContain('UNIQUE (session_id, kind)');
    expect(sql).toContain('UNIQUE (session_id, kind, seq)');
    expect(
      sql.match(/CHECK \(kind IN \('confirmation', 'organiser-notice'\)\)/g),
    ).toHaveLength(2);
  });

  it('writes both intents in the trigger on the payment row, once each', () => {
    const trigger = sql.slice(
      sql.indexOf('CREATE TRIGGER payment_events_email_intent'),
    );
    expect(trigger.match(/INSERT INTO email_outbox/g)).toHaveLength(2);
    expect(trigger.match(/WHERE NOT EXISTS/g)).toHaveLength(2);
  });

  it('gives payment_events no column for the email', () => {
    expect(sql).not.toMatch(/ALTER\s+TABLE\s+payment_events/i);
  });
});
