/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'payment record: deleting an endpoint that is already gone fails the run',
  file: 'src/stripe/webhook-endpoint.ts',
  edit: {
    from: "if (errorCode(error) !== 'resource_missing') throw error;",
    to: 'throw error;',
  },
  command: 'test:unit -- tests/unit/stripe-endpoint.test.ts',
};

export default fault;
