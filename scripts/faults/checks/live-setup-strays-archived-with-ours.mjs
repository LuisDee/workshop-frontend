/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'live setup: strays are archived with ours',
  file: 'src/stripe/strays.ts',
  edit: {
    from: '(p) => p.active && !isOurProduct(p.id) && names.has(sameName(p.name)),',
    to: '(p) => p.active && !isOurProduct(p.id),',
  },
  command: 'test:unit -- tests/unit/stripe-strays.test.ts',
};

export default fault;
