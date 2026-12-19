/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'payment record: a label that only starts with the workshop label counts as a place',
  file: 'src/record/derive.ts',
  edit: {
    from: 'row.workshop === scope.workshop',
    to: "(row.workshop ?? '').startsWith(scope.workshop)",
  },
  command: 'test:unit -- tests/unit/record-scope.test.ts',
};

export default fault;
