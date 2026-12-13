/** @type {import('../../lib/fault-registry.mjs').LintFault} */
const fault = {
  kind: 'lint',
  name: 'computed import.meta["env"] read outside the env boundary',
  file: 'src/seeded-import-meta-computed-env.ts',
  content: "export const mode = import.meta['env'];\n",
  rules: [
    '@typescript-eslint/dot-notation',
    '@typescript-eslint/no-unsafe-assignment',
    'no-restricted-syntax',
  ],
};

export default fault;
