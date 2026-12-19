/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'payment record: two managed endpoints stop the command for good',
  file: 'src/stripe/webhook-endpoint.ts',
  edit: {
    from: "    : { kind: 'prune', keep: holder.id, remove };",
    to: "    : { kind: 'error', message: 'more than one managed endpoint' };",
  },
  command: 'test:unit -- tests/unit/stripe-endpoint.test.ts',
};

export default fault;
