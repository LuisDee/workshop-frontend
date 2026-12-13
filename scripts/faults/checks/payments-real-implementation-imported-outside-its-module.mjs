/** @type {import('../../lib/fault-registry.mjs').LintFault} */
const fault = {
  kind: 'lint',
  name: 'payments real implementation imported outside its module',
  file: 'src/seeded-payments-real-import.ts',
  content: "export { realPayments } from './payments/real';\n",
  rules: ['no-restricted-imports'],
};

export default fault;
