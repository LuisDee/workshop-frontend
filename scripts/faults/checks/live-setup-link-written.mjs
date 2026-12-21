/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'live setup: the organiser account-wide Link setting is written',
  file: 'src/stripe/cli.ts',
  edit: {
    from: '  if (live) {\n    // Link is an account-wide',
    to: '  if (live && mode === "never") {\n    // Link is an account-wide',
  },
  command: 'test:unit -- tests/unit/live-setup-link.test.ts',
};

export default fault;
