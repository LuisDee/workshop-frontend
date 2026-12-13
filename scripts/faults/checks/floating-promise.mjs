/** @type {import('../../lib/fault-registry.mjs').LintFault} */
const fault = {
  kind: 'lint',
  name: 'floating promise',
  file: 'src/seeded-floating-promise.ts',
  content: 'Promise.resolve(1);\n',
  rules: ['@typescript-eslint/no-floating-promises'],
};

export default fault;
