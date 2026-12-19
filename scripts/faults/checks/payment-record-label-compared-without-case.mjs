/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'payment record: a workshop label in another case counts as a place',
  file: 'src/record/derive.ts',
  edit: {
    from: 'row.workshop === scope.workshop',
    to: 'row.workshop?.toLowerCase() === scope.workshop.toLowerCase()',
  },
  command: 'test:unit -- tests/unit/record-scope.test.ts',
};

export default fault;
