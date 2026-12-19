/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'payment record: a stored entry with an empty secret reads as a good one',
  file: 'src/stripe/pass-store.ts',
  edit: {
    from: "secret !== '' &&\n    ",
    to: '',
  },
  command: 'test:unit -- tests/unit/stripe-endpoint.test.ts',
};

export default fault;
