/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'payment record: a reconcile run ignores its insert cap',
  file: 'src/record/reconcile.ts',
  edit: {
    from: `limit: number = BUDGET.inserts,`,
    to: `limit: number = Number.POSITIVE_INFINITY,`,
  },
  command: 'test:unit -- tests/unit/record-reconcile.test.ts',
};

export default fault;
