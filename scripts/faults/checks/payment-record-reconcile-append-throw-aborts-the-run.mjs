/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'payment record: a reconcile append that throws aborts the loop',
  file: 'src/record/reconcile.ts',
  edit: {
    from: `      log({ event: 'reconcile', outcome: 'append-failed' });`,
    to: `      log({ event: 'reconcile', outcome: 'append-failed' });
      throw new Error('append failed');`,
  },
  command: 'test:unit -- tests/unit/record-reconcile.test.ts',
};

export default fault;
