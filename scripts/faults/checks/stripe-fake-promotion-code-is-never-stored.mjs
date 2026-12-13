/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'stripe fake returns a promotion code id but never stores the code',
  file: 'src/stripe/fake.ts',
  edit: {
    from: `    this.state.promos.set(id, {
      id,
      code: input.code,
      active: true,
      couponId: input.couponId,
      expiresAt: input.expiresAt,
      workshop: input.workshop,
    });
`,
    to: '    void [id, input.workshop];\n',
  },
  command: 'test:unit -- tests/unit/stripe-fake.test.ts',
};

export default fault;
