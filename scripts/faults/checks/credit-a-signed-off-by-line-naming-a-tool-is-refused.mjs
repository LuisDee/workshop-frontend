/** @type {import('../../lib/fault-registry.mjs').ScriptFault} */
const fault = {
  kind: 'script',
  name: 'credit: a "Signed-off-by" line naming a tool is refused',
  script: 'scripts/check-credit.mjs',
  args: ['--file'],
  message: `feat(page): add hero\n\nSigned-off-by: Claude Opus <noreply@anthropic.com>\n`,
  exit: 1,
  says: 'Signed-off-by: Claude Opus <noreply@anthropic.com>',
};

export default fault;
