import { readFileSync } from 'node:fs';

const migration = readFileSync(
  new URL('../../../migrations/0004_email_outbox.sql', import.meta.url),
  'utf8',
);
const from = migration.slice(
  migration.indexOf('  UNIQUE (session_id, kind)\n'),
);

const to = from
  .replace('  UNIQUE (session_id, kind)\n', '  CHECK (1)\n')
  .replace(
    /-- INSERT OR REPLACE deletes[\s\S]*?CREATE TRIGGER email_log_no_update/,
    'CREATE TRIGGER email_log_no_update',
  )
  .replace(
    /WHEN NEW\.kind = 'payment' AND NEW\.session_id IS NOT NULL\nBEGIN\n[\s\S]*?END;\n$/,
    "WHEN NEW.kind = 'payment' AND NEW.session_id IS NOT NULL\nBEGIN\n  INSERT INTO email_outbox (session_id, kind, created_at)\n  SELECT NEW.session_id, 'confirmation', NEW.stored_at / 1000;\nEND;\n",
  );

/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'email: outbox unique key removed',
  file: 'migrations/0004_email_outbox.sql',
  edit: { from, to },
  command: 'test:unit -- tests/unit/email-outbox.test.ts',
};

export default fault;
