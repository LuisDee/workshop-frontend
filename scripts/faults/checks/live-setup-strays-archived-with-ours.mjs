/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'live setup: strays are archived with ours',
  file: 'src/stripe/strays.ts',
  edit: {
    from: '.filter((p) => p.active && !isOurProduct(p.id))',
    to: '.filter((p) => p.active)',
  },
  command: 'test:unit -- tests/unit/stripe-strays.test.ts',
};

export default fault;
