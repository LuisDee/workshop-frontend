/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'live setup: live apply without a digest accepted',
  file: 'src/stripe/cli.ts',
  edit: {
    from: 'if (live && applyFlag && expectDigest === undefined) {',
    to: 'if (false && live && applyFlag && expectDigest === undefined) {',
  },
  command: 'test:unit -- tests/unit/live-setup-digest.test.ts',
};

export default fault;
