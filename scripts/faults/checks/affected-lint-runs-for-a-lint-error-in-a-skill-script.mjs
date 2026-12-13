/** @type {import('../../lib/fault-registry.mjs').AffectedFault} */
const fault = {
  kind: 'affected',
  name: 'affected: lint runs and fails for a lint error in a skill script',
  gate: 'lint',
  file: '.claude/skills/verify-workshop/seeded-affected-lint.mjs',
  content: 'const unused = 1;\n',
};

export default fault;
