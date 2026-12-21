/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'stripe sync: link wanted on at checkout',
  file: 'src/stripe/desired.ts',
  edit: {
    from: "export const LINK_AT_CHECKOUT = 'off' as const;",
    to: "export const LINK_AT_CHECKOUT = 'on' as const;",
  },
  command: 'test:unit -- tests/unit/stripe-link-setting.test.ts',
};

export default fault;
