/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'payment record: the replace trigger is removed',
  file: 'migrations/0001_payment_events.sql',
  edit: {
    from: `BEFORE INSERT ON payment_events
WHEN EXISTS (`,
    to: `BEFORE INSERT ON payment_events
WHEN 0 AND EXISTS (`,
  },
  command: 'test:unit -- tests/unit/record-ledger.test.ts',
};

export default fault;
