/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'payment record: a reconcile event is stamped with the object creation time, not the observation time',
  file: 'src/record/reconcile.ts',
  edit: {
    from: `    created: observedAt,
    data: { object },`,
    to: `    created: object.created,
    data: { object },`,
  },
  command: 'test:unit -- tests/unit/record-reconcile.test.ts',
};

export default fault;
