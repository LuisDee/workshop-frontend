/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'live setup: apply does not compare the plan digest',
  file: '.github/workflows/live-setup.yml',
  edit: {
    from: ' --archive-strays --expect-digest "$PLAN_DIGEST"',
    to: ' --archive-strays',
  },
  command: 'test:unit -- tests/unit/live-setup-workflow.test.ts',
};

export default fault;
