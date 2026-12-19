/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'payment record: an UPDATE statement is added to the writer',
  file: 'src/record/d1-ledger.ts',
  edit: {
    from: `const SELECT_SQL`,
    to: `const REPAIR_SQL = 'UPDATE payment_events SET status = 1';
const SELECT_SQL`,
  },
  command: 'test:unit -- tests/unit/record-append-only.test.ts',
};

export default fault;
