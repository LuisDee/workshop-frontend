/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'test booking: public link allows promotion codes',
  file: 'src/stripe/desired.ts',
  edit: {
    from: '    allowPromotionCodes: false,\n    automaticTax: false,\n    termsRequired: workshop.waiverRequired,',
    to: '    allowPromotionCodes: true,\n    automaticTax: false,\n    termsRequired: workshop.waiverRequired,',
  },
  command:
    'test:unit -- tests/unit/stripe-plan.test.ts tests/unit/stripe-test-booking.test.ts',
};

export default fault;
