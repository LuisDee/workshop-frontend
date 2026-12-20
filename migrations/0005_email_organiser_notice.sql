-- Adds the organiser-notice kind. The overseer applies this to the sandbox database first and notes the D1 Time Travel bookmark before the production run.
-- SQLite cannot widen a CHECK in place, so both tables are rebuilt (the 12-step rebuild) with every row and id kept.
-- The old trigger goes first: a trigger left pointing at a dropped table makes the later rename fail.
DROP TRIGGER payment_events_email_intent;

CREATE TABLE email_outbox_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('confirmation', 'organiser-notice')),
  created_at INTEGER NOT NULL,
  UNIQUE (session_id, kind)
);

CREATE TABLE email_log_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('confirmation', 'organiser-notice')),
  seq INTEGER NOT NULL CHECK (seq >= 1),
  event TEXT NOT NULL CHECK (
    event IN ('claimed', 'sent', 'retry', 'failed', 'skipped')
  ),
  at INTEGER NOT NULL,
  provider_id TEXT,
  reason TEXT,
  UNIQUE (session_id, kind, seq)
);

INSERT INTO email_outbox_new (id, session_id, kind, created_at)
SELECT id, session_id, kind, created_at FROM email_outbox ORDER BY id;

INSERT INTO email_log_new
  (id, session_id, kind, seq, event, at, provider_id, reason)
SELECT id, session_id, kind, seq, event, at, provider_id, reason
FROM email_log ORDER BY id;

-- Dropping a table fires no delete trigger, and its own triggers go with it.
DROP TABLE email_outbox;
DROP TABLE email_log;

ALTER TABLE email_outbox_new RENAME TO email_outbox;
ALTER TABLE email_log_new RENAME TO email_log;

CREATE TRIGGER email_outbox_no_update
BEFORE UPDATE ON email_outbox
BEGIN
  SELECT RAISE(ABORT, 'append-only');
END;

CREATE TRIGGER email_outbox_no_delete
BEFORE DELETE ON email_outbox
BEGIN
  SELECT RAISE(ABORT, 'append-only');
END;

-- INSERT OR REPLACE deletes the row it collides with without firing the delete trigger.
CREATE TRIGGER email_outbox_no_replace
BEFORE INSERT ON email_outbox
WHEN EXISTS (
  SELECT 1 FROM email_outbox
  WHERE (session_id = NEW.session_id AND kind = NEW.kind)
    OR (NEW.id IS NOT NULL AND id = NEW.id)
)
BEGIN
  SELECT RAISE(ABORT, 'append-only');
END;

CREATE TRIGGER email_log_no_update
BEFORE UPDATE ON email_log
BEGIN
  SELECT RAISE(ABORT, 'append-only');
END;

CREATE TRIGGER email_log_no_delete
BEFORE DELETE ON email_log
BEGIN
  SELECT RAISE(ABORT, 'append-only');
END;

CREATE TRIGGER email_log_no_replace
BEFORE INSERT ON email_log
WHEN EXISTS (
  SELECT 1 FROM email_log
  WHERE (session_id = NEW.session_id AND kind = NEW.kind AND seq = NEW.seq)
    OR (NEW.id IS NOT NULL AND id = NEW.id)
)
BEGIN
  SELECT RAISE(ABORT, 'append-only');
END;

-- Bookings made before this migration are explained and never noticed later, so turning the notice on sends no burst of old ones.
INSERT INTO email_outbox (session_id, kind, created_at)
SELECT session_id, 'organiser-notice', created_at
FROM email_outbox
WHERE kind = 'confirmation'
ORDER BY id;

INSERT INTO email_log (session_id, kind, seq, event, at, reason)
SELECT session_id, 'organiser-notice', 1, 'skipped', unixepoch(), 'before-notice'
FROM email_outbox
WHERE kind = 'organiser-notice'
ORDER BY id;

CREATE TRIGGER payment_events_email_intent
AFTER INSERT ON payment_events
WHEN NEW.kind = 'payment' AND NEW.session_id IS NOT NULL
BEGIN
  INSERT INTO email_outbox (session_id, kind, created_at)
  SELECT NEW.session_id, 'confirmation', NEW.stored_at / 1000
  WHERE NOT EXISTS (
    SELECT 1 FROM email_outbox
    WHERE session_id = NEW.session_id AND kind = 'confirmation'
  );
  INSERT INTO email_outbox (session_id, kind, created_at)
  SELECT NEW.session_id, 'organiser-notice', NEW.stored_at / 1000
  WHERE NOT EXISTS (
    SELECT 1 FROM email_outbox
    WHERE session_id = NEW.session_id AND kind = 'organiser-notice'
  );
END;
