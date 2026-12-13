/** @type {import('../../lib/fault-registry.mjs').LintFault} */
const fault = {
  kind: 'lint',
  name: 'import.meta.env read outside the env boundary',
  file: 'src/seeded-import-meta-env.ts',
  content: 'export const mode = import.meta.env.MODE;\n',
  rules: [
    '@typescript-eslint/no-unsafe-assignment',
    '@typescript-eslint/no-unsafe-member-access',
    'no-restricted-syntax',
  ],
};

export default fault;
