/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'live setup: actor condition removed',
  file: '.github/workflows/live-setup.yml',
  edit: { from: " && github.actor == 'LuisDee'", to: '' },
  command: 'test:unit -- tests/unit/live-setup-workflow.test.ts',
};

export default fault;
