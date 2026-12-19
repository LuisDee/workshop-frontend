/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'payment record: a checkout for another product counts as a workshop place',
  file: 'src/record/derive.ts',
  edit: {
    from: "  if (row.mode !== 'payment') return false;\n",
    to: '',
  },
  command: 'test:unit -- tests/unit/record-scope.test.ts',
};

export default fault;
