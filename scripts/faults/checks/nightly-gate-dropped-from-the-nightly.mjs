/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'nightly gate dropped from the nightly',
  file: 'scripts/gates/70-flake.mjs',
  edit: { from: '  nightly: true,\n', to: '' },
  command: 'test:unit -- tests/unit/nightly-gates.test.ts',
};

export default fault;
