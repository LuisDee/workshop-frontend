import { CREDIT } from '../../lib/fault-seeds.mjs';

/** @type {import('../../lib/fault-registry.mjs').ScriptFault} */
const fault = {
  kind: 'script',
  name: 'credit: a commit message crediting a model is refused',
  script: 'scripts/check-credit.mjs',
  args: ['--file'],
  message: `feat(page): add hero\n\n${CREDIT}\n`,
  exit: 1,
  says: CREDIT,
};

export default fault;
