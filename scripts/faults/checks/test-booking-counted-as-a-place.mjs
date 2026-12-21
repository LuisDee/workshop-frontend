/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'test booking: counted as a place',
  file: 'src/record/derive.ts',
  edit: {
    from: '    if (isTestBooking(payment)) {',
    to: '    if (isTestBooking(payment) && payment.amount < 0) {',
  },
  command: 'test:unit -- tests/unit/record-test-booking.test.ts',
};

export default fault;
