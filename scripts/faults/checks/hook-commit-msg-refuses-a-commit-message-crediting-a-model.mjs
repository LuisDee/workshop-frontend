import { CREDIT } from '../../lib/fault-seeds.mjs';

/** @type {import('../../lib/fault-registry.mjs').HookFault} */
const fault = {
  kind: 'hook',
  name: 'hook: commit-msg refuses a commit message crediting a model',
  message: `feat(page): add hero\n\n${CREDIT}\n`,
  exit: 1,
};

export default fault;
