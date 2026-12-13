import { FACTS_DIR } from '../../lib/fault-seeds.mjs';

/** @type {import('../../lib/fault-registry.mjs').RuleFault} */
const fault = {
  kind: 'rule',
  name: 'facts: date typed outside the content file',
  file: 'src/seeded-date.ts',
  content: "export const date = '2027-01-23';\n",
  rules: ['no-restricted-syntax'],
  says: `${FACTS_DIR}/`,
};

export default fault;
