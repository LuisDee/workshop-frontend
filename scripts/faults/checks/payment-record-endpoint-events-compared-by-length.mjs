/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'payment record: an endpoint listening for other events reads as in sync when the count matches',
  file: 'src/stripe/webhook-endpoint.ts',
  edit: {
    from: 'a.length === b.length && a.every((item) => b.includes(item));',
    to: 'a.length === b.length;',
  },
  command: 'test:unit -- tests/unit/stripe-endpoint.test.ts',
};

export default fault;
