/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'payment record: the sync leaves an endpoint whose secret was lost',
  file: 'src/stripe/webhook-endpoint.ts',
  edit: {
    from: `  if (!secretStored) {`,
    to: `  if (false as boolean) {`,
  },
  command: 'test:unit -- tests/unit/stripe-endpoint.test.ts',
};

export default fault;
