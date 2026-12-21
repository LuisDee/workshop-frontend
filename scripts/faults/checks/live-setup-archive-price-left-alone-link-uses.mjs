/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'live setup: archive a price a left-alone link uses',
  file: 'src/stripe/strays.ts',
  edit: {
    from: '      if (goes) continue;',
    to: '      if (goes || !goes) continue;',
  },
  command: 'test:unit -- tests/unit/stripe-strays.test.ts',
};

export default fault;
