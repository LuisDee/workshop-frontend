/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'payment record: the sync prints a webhook signing secret',
  file: 'src/env/guard.ts',
  edit: {
    from: `.replace(WEBHOOK_SECRET_SHAPE, 'whsec_...')`,
    to: ``,
  },
  command: 'test:unit -- tests/unit/guard.test.ts',
};

export default fault;
