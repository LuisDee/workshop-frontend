/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'ci loses its schedule trigger',
  file: '.github/workflows/ci.yml',
  edit: { from: "  schedule:\n    - cron: '17 2 * * *'\n", to: '' },
  command: 'test:unit -- tests/unit/nightly-gates.test.ts',
};

export default fault;
