/** @type {import('../../lib/fault-registry.mjs').ScriptFault} */
const fault = {
  kind: 'script',
  name: 'credit: the same message without it passes',
  script: 'scripts/check-credit.mjs',
  args: ['--file'],
  message: 'feat(page): add hero\n',
  exit: 0,
};

export default fault;
