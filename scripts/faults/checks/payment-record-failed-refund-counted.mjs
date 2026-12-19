/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'payment record: a failed refund counts as money back',
  file: 'src/record/derive.ts',
  edit: {
    from: "const REFUND_VOID = new Set(['failed', 'canceled']);",
    to: "const REFUND_VOID = new Set(['canceled']);",
  },
  command: 'test:unit -- tests/unit/record-money.test.ts',
};

export default fault;
