-- The payment record. Rows are only ever inserted. The code that writes it
-- (src/record/d1-ledger.ts) never issues UPDATE, DELETE or REPLACE, and the
-- triggers below refuse all three if anyone else does.
CREATE TABLE payment_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL UNIQUE,
  object_id TEXT NOT NULL,
  object_key TEXT NOT NULL,
  event_type TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (
    kind IN ('payment', 'payment_failed', 'refund', 'charge_refunded', 'dispute')
  ),
  session_id TEXT,
  payment_intent TEXT,
  charge_id TEXT,
  customer_id TEXT,
  payment_link_id TEXT,
  amount INTEGER NOT NULL,
  currency TEXT NOT NULL,
  status TEXT NOT NULL,
  buyer_name TEXT,
  buyer_email TEXT,
  instagram TEXT,
  event_created INTEGER NOT NULL,
  stored_at INTEGER NOT NULL,
  UNIQUE (object_key, event_type)
);

CREATE TRIGGER payment_events_no_update
BEFORE UPDATE ON payment_events
BEGIN
  SELECT RAISE(ABORT, 'append-only');
END;

CREATE TRIGGER payment_events_no_delete
BEFORE DELETE ON payment_events
BEGIN
  SELECT RAISE(ABORT, 'append-only');
END;

-- INSERT OR REPLACE deletes the row it collides with without firing the
-- delete trigger (SQLite runs delete triggers for REPLACE only when
-- recursive_triggers is on). So an insert that would collide is refused
-- here, before any row is deleted. The writer checks for a collision first
-- and inserts nothing for a repeat, so its inserts never reach this trigger.
CREATE TRIGGER payment_events_no_replace
BEFORE INSERT ON payment_events
WHEN EXISTS (
  SELECT 1 FROM payment_events
  WHERE event_id = NEW.event_id
    OR (object_key = NEW.object_key AND event_type = NEW.event_type)
    OR (NEW.id IS NOT NULL AND id = NEW.id)
)
BEGIN
  SELECT RAISE(ABORT, 'append-only');
END;
