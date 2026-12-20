CREATE TABLE email_outbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('confirmation')),
  created_at INTEGER NOT NULL,
  UNIQUE (session_id, kind)
);

CREATE TABLE email_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('confirmation')),
  seq INTEGER NOT NULL CHECK (seq >= 1),
  event TEXT NOT NULL CHECK (
    event IN ('claimed', 'sent', 'retry', 'failed', 'skipped')
  ),
  at INTEGER NOT NULL,
  provider_id TEXT,
  reason TEXT,
  UNIQUE (session_id, kind, seq)
);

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

INSERT INTO email_outbox (session_id, kind, created_at)
SELECT session_id, 'confirmation', MIN(stored_at) / 1000
FROM payment_events
WHERE kind = 'payment' AND session_id IS NOT NULL
GROUP BY session_id;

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
END;
