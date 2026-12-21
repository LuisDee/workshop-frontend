/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'live setup: placeholder site url accepted',
  file: 'src/stripe/cli.ts',
  edit: {
    from: '    PLACEHOLDER_HOST.test(hostname) ||\n',
    to: '',
  },
  command: 'test:unit -- tests/unit/live-setup-site-url.test.ts',
};

export default fault;
