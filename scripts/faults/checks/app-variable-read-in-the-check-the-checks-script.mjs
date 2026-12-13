/** @type {import('../../lib/fault-registry.mjs').LintFault} */
const fault = {
  kind: 'lint',
  name: 'app variable read in the check-the-checks script',
  file: 'scripts/check-the-checks.mjs',
  append: true,
  content: "\nexport const seededMode = process.env['APP_ENV'];\n",
  rules: ['@typescript-eslint/dot-notation', 'no-restricted-syntax'],
};

export default fault;
