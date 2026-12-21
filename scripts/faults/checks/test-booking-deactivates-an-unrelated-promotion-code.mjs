/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'test booking: deactivates an unrelated promotion code',
  file: 'src/stripe/plan.ts',
  edit: {
    from: '  return (\n    promo.workshop === workshop ||',
    to: '  return (\n    true ||\n    promo.workshop === workshop ||',
  },
  command:
    'test:unit -- tests/unit/stripe-plan.test.ts tests/unit/stripe-test-booking.test.ts tests/unit/stripe-cli.test.ts',
};

export default fault;
