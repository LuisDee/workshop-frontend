/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'payment record: the update trigger is removed',
  file: 'migrations/0001_payment_events.sql',
  edit: {
    from: `BEFORE UPDATE ON payment_events
BEGIN
  SELECT RAISE(ABORT, 'append-only');`,
    to: `BEFORE UPDATE ON payment_events
BEGIN
  SELECT 1;`,
  },
  command: 'test:unit -- tests/unit/record-ledger.test.ts',
};

export default fault;
