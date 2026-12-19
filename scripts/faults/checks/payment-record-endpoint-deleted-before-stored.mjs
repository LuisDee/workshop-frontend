/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'payment record: the old endpoint is deleted before the new secret is stored',
  file: 'src/stripe/webhook-endpoint.ts',
  edit: {
    from: '      await createAndStore(gateway, store, desired);\n      await deleteAll(gateway, action.remove);',
    to: '      await deleteAll(gateway, action.remove);\n      await createAndStore(gateway, store, desired);',
  },
  command: 'test:unit -- tests/unit/stripe-endpoint.test.ts',
};

export default fault;
