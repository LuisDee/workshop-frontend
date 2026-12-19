/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'payment record: an endpoint the sync did not create at the site address reads as in sync',
  file: 'src/stripe/webhook-endpoint.ts',
  edit: {
    from: '(endpoint) => !endpoint.managed && endpoint.url === desired.url,',
    to: '() => false,',
  },
  command: 'test:unit -- tests/unit/stripe-endpoint.test.ts',
};

export default fault;
