CREATE TABLE reconcile_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ran_at INTEGER NOT NULL,
  complete INTEGER NOT NULL CHECK (complete IN (0, 1)),
  stripe_places INTEGER NOT NULL,
  record_places INTEGER NOT NULL,
  inserted INTEGER NOT NULL,
  unhealed INTEGER NOT NULL,
  stripe_calls INTEGER NOT NULL
);

CREATE TRIGGER reconcile_runs_no_update
BEFORE UPDATE ON reconcile_runs
BEGIN
  SELECT RAISE(ABORT, 'append-only');
END;

CREATE TRIGGER reconcile_runs_no_delete
BEFORE DELETE ON reconcile_runs
BEGIN
  SELECT RAISE(ABORT, 'append-only');
END;
