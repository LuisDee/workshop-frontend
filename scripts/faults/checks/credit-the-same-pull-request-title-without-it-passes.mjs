import { NO_PR } from '../../lib/fault-seeds.mjs';

/** @type {import('../../lib/fault-registry.mjs').ScriptFault} */
const fault = {
  kind: 'script',
  name: 'credit: the same pull request title without it passes',
  script: 'scripts/check-credit.mjs',
  args: [],
  env: { ...NO_PR, PR_TITLE: 'feat: x' },
  exit: 0,
};

export default fault;
