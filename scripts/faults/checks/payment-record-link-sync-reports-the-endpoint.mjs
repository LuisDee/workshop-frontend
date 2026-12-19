/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'payment record: the link sync takes part in the endpoint',
  file: 'src/stripe/cli.ts',
  edit: {
    from: '  const writeCalls = gateway.writeCalls - writesBefore;',
    to: "  out('webhook endpoint');\n  const writeCalls = gateway.writeCalls - writesBefore;",
  },
  command: 'test:unit -- tests/unit/stripe-endpoint.test.ts',
};

export default fault;
