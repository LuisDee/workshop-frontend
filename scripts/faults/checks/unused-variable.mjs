/** @type {import('../../lib/fault-registry.mjs').LintFault} */
const fault = {
  kind: 'lint',
  name: 'unused variable',
  file: 'scripts/seeded-unused-variable.mjs',
  content: 'const unused = 1;\n',
  rules: ['@typescript-eslint/no-unused-vars'],
};

export default fault;
