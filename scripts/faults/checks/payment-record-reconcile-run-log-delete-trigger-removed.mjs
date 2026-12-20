/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'payment record: the run log delete trigger is removed',
  file: 'migrations/0003_reconcile_runs.sql',
  edit: {
    from: `BEFORE DELETE ON reconcile_runs
BEGIN
  SELECT RAISE(ABORT, 'append-only');`,
    to: `BEFORE DELETE ON reconcile_runs
BEGIN
  SELECT 1;`,
  },
  command: 'test:unit -- tests/unit/record-run-log.test.ts',
};

export default fault;
