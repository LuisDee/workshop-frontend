/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'browser decision skips on main',
  file: 'scripts/lib/browser-change.mjs',
  edit: {
    from: "if (event !== 'pull_request') {",
    to: 'if (event === undefined) {',
  },
  command: 'test:unit -- tests/unit/browser-change.test.ts',
};

export default fault;
