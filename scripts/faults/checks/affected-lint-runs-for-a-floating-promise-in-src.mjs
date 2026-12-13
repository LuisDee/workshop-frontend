/** @type {import('../../lib/fault-registry.mjs').AffectedFault} */
const fault = {
  kind: 'affected',
  name: 'affected: lint runs and fails for a floating promise in src',
  gate: 'lint',
  file: 'src/seeded-affected-lint.ts',
  content: 'Promise.resolve(1);\n',
};

export default fault;
