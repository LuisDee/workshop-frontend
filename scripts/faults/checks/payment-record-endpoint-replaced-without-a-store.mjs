/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'payment record: the endpoint command replaces an endpoint on a machine with no password store',
  file: 'src/stripe/webhook-endpoint.ts',
  edit: {
    from: "return store.kind === 'no-store' || store.kind === 'locked'",
    to: 'return false as boolean',
  },
  command: 'test:unit -- tests/unit/stripe-endpoint.test.ts',
};

export default fault;
