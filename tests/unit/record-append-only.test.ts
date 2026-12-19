import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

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

describe('only the webhook writes the payment record', () => {
  const files = sourceFiles('src');
  const importing = (needle: RegExp) =>
    files.filter((file) => needle.test(read(file))).sort();

  it('builds the database ledger in the webhook route and nowhere else', () => {
    expect(importing(/createD1Ledger/)).toEqual([
      'src/pages/api/stripe/webhook.ts',
      'src/record/d1-ledger.ts',
    ]);
  });

  it('reads the D1 binding in the webhook route and nowhere else', () => {
    expect(importing(/cloudflare:workers/)).toEqual([
      'src/cloudflare-workers.d.ts',
      'src/pages/api/stripe/webhook.ts',
    ]);
  });

  it('calls append only inside the one ingest function', () => {
    expect(importing(/\.append\(/)).toEqual(['src/record/ingest.ts']);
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
