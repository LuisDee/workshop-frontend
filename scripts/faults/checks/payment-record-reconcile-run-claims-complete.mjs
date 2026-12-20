/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'payment record: a reconcile run that stopped at a cap is logged complete',
  file: 'src/record/reconcile.ts',
  edit: {
    from: `complete: observed.incompleteLists === 0,`,
    to: `complete: true,`,
  },
  command: 'test:unit -- tests/unit/record-reconcile.test.ts',
};

export default fault;
