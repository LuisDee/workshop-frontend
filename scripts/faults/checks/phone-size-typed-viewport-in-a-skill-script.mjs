/** @type {import('../../lib/fault-registry.mjs').RuleFault} */
const fault = {
  kind: 'rule',
  name: 'phone size: typed viewport in a skill script',
  file: '.claude/skills/verify-workshop/seeded-phone-viewport.mjs',
  content: 'export const size = { width: 390, height: 844 };\n',
  rules: ['no-restricted-syntax'],
};

export default fault;
