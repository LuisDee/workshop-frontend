/** @type {import('../../lib/fault-registry.mjs').LintFault} */
const fault = {
  kind: 'lint',
  name: 'process.env read outside the env boundary',
  file: 'src/seeded-env-read.ts',
  content: 'export const key = process.env.STRIPE_SECRET_KEY;\n',
  rules: ['no-restricted-syntax'],
};

export default fault;
