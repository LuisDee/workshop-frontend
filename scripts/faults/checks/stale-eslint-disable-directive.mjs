/** @type {import('../../lib/fault-registry.mjs').LintFault} */
const fault = {
  kind: 'lint',
  name: 'stale eslint-disable directive',
  file: 'src/seeded-stale-directive.ts',
  content: '// eslint-disable-next-line no-console\nexport const value = 1;\n',
  rules: ['unused-eslint-disable-directive'],
};

export default fault;
