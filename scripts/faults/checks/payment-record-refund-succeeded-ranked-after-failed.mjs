/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'payment record: a refund that succeeded and then failed reads as refunded',
  file: 'src/record/derive.ts',
  edit: {
    from: '  succeeded: 2,\n  failed: 3,',
    to: '  succeeded: 4,\n  failed: 3,',
  },
  command: 'test:unit -- tests/unit/record-money.test.ts',
};

export default fault;
