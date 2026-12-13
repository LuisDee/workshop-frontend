/** @type {import('../../lib/fault-registry.mjs').LintFault} */
const fault = {
  kind: 'lint',
  name: 'booking real implementation imported outside its module',
  file: 'src/seeded-booking-real-import.ts',
  content: "export { realBooking } from './booking/real';\n",
  rules: ['no-restricted-imports'],
};

export default fault;
