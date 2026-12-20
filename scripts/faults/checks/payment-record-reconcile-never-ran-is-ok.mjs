/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'payment record: the judge calls a record that never ran ok',
  file: 'src/record/status.ts',
  edit: {
    from: `state: 'never_ran',`,
    to: `state: 'ok',`,
  },
  command: 'test:unit -- tests/unit/record-status.test.ts',
};

export default fault;
