import { CREDIT, NO_PR } from '../../lib/fault-seeds.mjs';

/** @type {import('../../lib/fault-registry.mjs').ScriptFault} */
const fault = {
  kind: 'script',
  name: 'credit: a credit inside a pull request title is refused',
  script: 'scripts/check-credit.mjs',
  args: [],
  env: { ...NO_PR, PR_TITLE: `feat: x (${CREDIT.split(' <')[0] ?? ''})` },
  exit: 1,
  says: 'The pull request title',
};

export default fault;
