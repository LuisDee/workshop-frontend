/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'payment record: a reconcile list ignores its page cap',
  file: 'src/record/reconcile.ts',
  edit: {
    from: `page < BUDGET.pagesPerList`,
    to: `page < 1000`,
  },
  command: 'test:unit -- tests/unit/record-reconcile.test.ts',
};

export default fault;
