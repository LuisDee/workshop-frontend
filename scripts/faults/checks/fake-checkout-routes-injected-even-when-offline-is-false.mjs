/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'fake checkout routes injected even when OFFLINE=false',
  file: 'src/payments/fake-checkout/integration.ts',
  edit: {
    from: 'if (!parseEnvironment(raw).offline) return;',
    to: 'void parseEnvironment(raw);',
  },
  command: 'test:unit -- tests/unit/fake-checkout-build.test.ts',
};

export default fault;
