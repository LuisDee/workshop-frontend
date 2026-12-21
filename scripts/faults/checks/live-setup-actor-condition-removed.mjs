/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'live setup: actor condition removed',
  file: '.github/workflows/live-setup.yml',
  edit: {
    from: "  plan:\n    if: ${{ inputs.confirm == 'create live links' && github.actor == 'LuisDee'",
    to: "  plan:\n    if: ${{ inputs.confirm == 'create live links'",
  },
  command: 'test:unit -- tests/unit/live-setup-workflow.test.ts',
};

export default fault;
