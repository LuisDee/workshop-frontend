/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'payment record: a row stored with no mode reads back as a payment',
  file: 'src/record/d1-ledger.ts',
  edit: {
    from: 'mode: record.mode,',
    to: "mode: record.mode ?? 'payment',",
  },
  command: 'test:unit -- tests/unit/record-ledger.test.ts',
};

export default fault;
