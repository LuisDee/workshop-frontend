/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'payment record: a signing secret stored for another endpoint reads as in sync',
  file: 'src/stripe/webhook-endpoint.ts',
  edit: {
    from: '? managed.find((endpoint) => endpoint.id === store.endpointId)',
    to: '? managed[0]',
  },
  command: 'test:unit -- tests/unit/stripe-endpoint.test.ts',
};

export default fault;
