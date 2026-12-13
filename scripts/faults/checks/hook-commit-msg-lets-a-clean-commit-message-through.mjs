/** @type {import('../../lib/fault-registry.mjs').HookFault} */
const fault = {
  kind: 'hook',
  name: 'hook: commit-msg lets a clean commit message through',
  message: 'feat(page): add hero\n',
  exit: 0,
};

export default fault;
