/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'payment record: the unmatched list shows a refund once for each of its events',
  file: 'src/record/derive.ts',
  edit: {
    from: '    for (const row of latestPerObject(group)) {',
    to: '    for (const row of group) {',
  },
  command: 'test:unit -- tests/unit/record-scope.test.ts',
};

export default fault;
