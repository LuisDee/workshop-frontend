/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'live setup: placeholder site url accepted',
  file: 'src/stripe/cli.ts',
  edit: {
    from: "if (protocol !== 'https:' || PLACEHOLDER_HOST.test(hostname)) {",
    to: "if (protocol !== 'https:') {",
  },
  command: 'test:unit -- tests/unit/live-setup-site-url.test.ts',
};

export default fault;
