/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'payment record: the endpoint check names only the first hand-made endpoint at the address',
  file: 'src/stripe/webhook-endpoint.ts',
  edit: {
    from: '    ...reports.map(',
    to: '    ...reports.slice(0, 1).map(',
  },
  command: 'test:unit -- tests/unit/stripe-endpoint.test.ts',
};

export default fault;
