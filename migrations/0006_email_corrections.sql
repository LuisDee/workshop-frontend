-- A buyer's email corrected on the Stripe customer, and the log of the one confirmation sent to it.
-- New tables only: no row, trigger or table of an earlier migration changes, so the Worker that is live keeps working.
CREATE TABLE email_changes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL UNIQUE,
  customer_id TEXT NOT NULL,
  email TEXT,
  previous_email TEXT,
  event_created INTEGER NOT NULL,
  stored_at INTEGER NOT NULL
);

CREATE TABLE correction_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,
  address TEXT NOT NULL,
  seq INTEGER NOT NULL CHECK (seq >= 1),
  event TEXT NOT NULL CHECK (
    event IN ('claimed', 'sent', 'retry', 'failed', 'skipped')
  ),
  at INTEGER NOT NULL,
  provider_id TEXT,
  reason TEXT,
  UNIQUE (session_id, address, seq)
);

CREATE TRIGGER email_changes_no_update
BEFORE UPDATE ON email_changes
BEGIN
  SELECT RAISE(ABORT, 'append-only');
END;

CREATE TRIGGER email_changes_no_delete
BEFORE DELETE ON email_changes
BEGIN
  SELECT RAISE(ABORT, 'append-only');
END;

-- INSERT OR REPLACE deletes the row it collides with without firing the delete trigger.
CREATE TRIGGER email_changes_no_replace
BEFORE INSERT ON email_changes
WHEN EXISTS (
  SELECT 1 FROM email_changes
  WHERE event_id = NEW.event_id
    OR (NEW.id IS NOT NULL AND id = NEW.id)
)
BEGIN
  SELECT RAISE(ABORT, 'append-only');
END;

CREATE TRIGGER correction_log_no_update
BEFORE UPDATE ON correction_log
BEGIN
  SELECT RAISE(ABORT, 'append-only');
END;

CREATE TRIGGER correction_log_no_delete
BEFORE DELETE ON correction_log
BEGIN
  SELECT RAISE(ABORT, 'append-only');
END;

CREATE TRIGGER correction_log_no_replace
BEFORE INSERT ON correction_log
WHEN EXISTS (
  SELECT 1 FROM correction_log
  WHERE (session_id = NEW.session_id AND address = NEW.address AND seq = NEW.seq)
    OR (NEW.id IS NOT NULL AND id = NEW.id)
)
BEGIN
  SELECT RAISE(ABORT, 'append-only');
END;
