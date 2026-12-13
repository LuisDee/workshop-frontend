/** @type {import('../../lib/fault-registry.mjs').LintFault} */
const fault = {
  kind: 'lint',
  name: 'payments offline implementation imported outside its module',
  file: 'src/seeded-payments-offline-import.ts',
  content: "export { offlinePayments } from './payments/offline';\n",
  rules: ['no-restricted-imports'],
};

export default fault;
