/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'payment record: the charge total counts while a refund object is known',
  file: 'src/record/derive.ts',
  edit: {
    from: 'refunds.length > 0\n        ? sum(',
    to: 'refunds.length > 0 && snapshot === undefined\n        ? sum(',
  },
  command: 'test:unit -- tests/unit/record-money.test.ts',
};

export default fault;
