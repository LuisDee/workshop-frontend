/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'live setup: apply writes without checking the digest',
  file: 'src/stripe/cli.ts',
  edit: {
    from: 'flags.expectDigest !== undefined && flags.expectDigest !== digest',
    to: 'false',
  },
  command: 'test:unit -- tests/unit/live-setup-plan.test.ts',
};

export default fault;
