/** @type {import('../../lib/fault-registry.mjs').ScriptFault} */
const fault = {
  kind: 'script',
  name: 'credit: a "Assisted-by" line naming a tool is refused',
  script: 'scripts/check-credit.mjs',
  args: ['--file'],
  message: `feat(page): add hero\n\nAssisted-by: Claude\n`,
  exit: 1,
  says: 'Assisted-by: Claude',
};

export default fault;
