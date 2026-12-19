/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'payment record: a hand-made endpoint under another spelling of the address reads as in sync',
  file: 'src/stripe/webhook-endpoint.ts',
  edit: {
    from: '        routeOf(endpoint.url) === route,',
    to: '        endpoint.url === desired.url,',
  },
  command: 'test:unit -- tests/unit/stripe-endpoint.test.ts',
};

export default fault;
