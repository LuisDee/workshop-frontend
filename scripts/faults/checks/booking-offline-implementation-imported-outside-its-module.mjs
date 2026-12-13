/** @type {import('../../lib/fault-registry.mjs').LintFault} */
const fault = {
  kind: 'lint',
  name: 'booking offline implementation imported outside its module',
  file: 'src/seeded-booking-offline-import.ts',
  content: "export { offlineBooking } from './booking/offline';\n",
  rules: ['no-restricted-imports'],
};

export default fault;
