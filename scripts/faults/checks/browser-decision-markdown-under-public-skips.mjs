/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'browser decision skips markdown under public',
  file: 'scripts/lib/browser-change.mjs',
  edit: {
    from: "  'public/**',\n",
    to: '',
  },
  command: 'test:unit -- tests/unit/browser-change.test.ts',
};

export default fault;
