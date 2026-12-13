/** @type {import('../../lib/fault-registry.mjs').LintFault} */
const fault = {
  kind: 'lint',
  name: 'payments module imports a booking implementation',
  file: 'src/payments/seeded-cross-import.ts',
  content: "export { offlineBooking } from '../booking/offline';\n",
  rules: ['no-restricted-imports'],
};

export default fault;
